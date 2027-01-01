import {
  RPC_SCHEMA_VERSION,
  SERIES_PAGE_SIZE,
  type SeriesPreview,
  validateWorkerRequest,
} from '@pji-workbench/contracts'
import { describe, expect, it, vi } from 'vitest'
import { MAX_EXPORT_ROWS } from '../src/features/export.js'
import { peakSample, readSpectrumPage, spectrumCsv } from '../src/features/source/spectrum-data.js'

function request(x: number, start = 0) {
  const input = validateWorkerRequest({
    schemaVersion: RPC_SCHEMA_VERSION,
    requestId: 'test',
    kind: 'series.read',
    payload: {
      documentId: 'doc',
      sourceId: 'src',
      datasetId: 'map',
      axisId: 'shift',
      generation: 1,
      component: 0,
      start,
      fixedIndices: [
        { axisId: 'x', index: x },
        { axisId: 'y', index: 2 },
      ],
    },
  })
  if (input.kind !== 'series.read') throw Error('Expected spectrum')
  return input.payload
}
function series(...values: number[]): SeriesPreview {
  return {
    name: 'Raman',
    length: values.length,
    xName: 'Shift',
    xUnit: 'cm⁻¹',
    yName: 'Intensity',
    yUnit: 'counts',
    x: Float64Array.from(values, (_, i) => 500 + i * 2),
    y: Float64Array.from(values),
  }
}
describe('spectrum inspection and export', () => {
  it('jumps to the first highest finite calibrated sample, including negative values', () => {
    expect(peakSample(series(Number.NaN, -9, -1, -1, Infinity))).toBe(2)
    expect(peakSample({ ...series(100, 1), x: Float64Array.of(Number.NaN, 3) })).toBe(1)
    expect(peakSample(series(Number.NaN, -Infinity))).toBeUndefined()
  })
  it('reuses the first page at the pin and refuses shifted or incompatible references', async () => {
    const current = series(1, 2, 3)
    const readSeries = vi.fn(async () => current)
    const signal = new AbortController().signal
    const same = await readSpectrumPage({ readSeries }, request(1), request(1), signal)
    expect(same.current).toBe(same.pinned)
    expect(readSeries).toHaveBeenCalledOnce()
    await expect(
      readSpectrumPage({ readSeries }, request(1), { ...request(1), component: 1 }, signal),
    ).rejects.toThrow(/same dataset/)
    for (const invalid of [
      { x: Float64Array.of(501, 502, 504) },
      { yUnit: 'keV' },
      { xUnit: 'mm' },
      { length: 12 },
    ]) {
      readSeries.mockResolvedValueOnce(current).mockResolvedValueOnce({ ...current, ...invalid })
      await expect(
        readSpectrumPage({ readSeries }, request(1), request(2), signal),
      ).rejects.toThrow(/coordinates or units/)
    }
  })
  it('tells how much of both spectra is read', async () => {
    const signal = new AbortController().signal
    const told: string[] = []
    const onProgress = (done: number, total: number) => told.push(`${done}/${total}`)
    const readSeries = async (
      _request: unknown,
      _signal?: AbortSignal,
      tell?: (done: number, total: number) => void,
    ) => {
      tell?.(2, 3)
      tell?.(3, 3)
      return series(1, 2, 3)
    }
    await readSpectrumPage({ readSeries }, request(1), undefined, signal, onProgress)
    expect(told.splice(0)).toEqual(['2/3', '3/3'])
    await readSpectrumPage({ readSeries }, request(1), request(1), signal, onProgress)
    expect(told.splice(0)).toEqual(['2/3', '3/3'])
    await readSpectrumPage({ readSeries }, request(1), request(2), signal, onProgress)
    expect(told).toEqual(['2/6', '3/6', '5/6', '6/6'])
  })
  it('quotes metadata, keeps absolute indices and leaves invalid pairs blank', async () => {
    const blob = await spectrumCsv({
      current: { ...series(-2.5, Number.NaN, 1), xName: '=A1,"x"\r\nline' },
      pinned: series(2, 4, Infinity),
      request: request(4, 4096),
      pinnedRequest: request(2, 4096),
    })
    const [header, ...rows] = (await blob.text()).trim().split('\r\n')
    expect(header).toContain('"Coordinate =A1,""x"" line [cm⁻¹]"')
    expect(rows).toEqual(['4096,500,-2.5,2,-4.5', '4097,502,,4,', '4098,504,1,,'])
  })
  it('aborts between pages and enforces the analysis export row budget before requesting data', async () => {
    const current = { ...series(1, 2), length: SERIES_PAGE_SIZE + 2 }
    const controller = new AbortController()
    const client = {
      readSeries: vi.fn(async () => ({
        ...current,
        x: new Float64Array(SERIES_PAGE_SIZE),
        y: new Float64Array(SERIES_PAGE_SIZE),
      })),
    }
    const full = { client, signal: controller.signal, onProgress: () => controller.abort() }
    await expect(
      spectrumCsv(
        { current: { ...current, length: MAX_EXPORT_ROWS + 1 }, request: request(1) },
        full,
      ),
    ).rejects.toThrow(/page export/)
    expect(client.readSeries).not.toHaveBeenCalled()
    await expect(
      spectrumCsv({ current, request: request(1, SERIES_PAGE_SIZE) }, full),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(client.readSeries).toHaveBeenCalledOnce()
  })
})
