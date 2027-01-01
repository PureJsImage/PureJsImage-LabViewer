import { rpcRequest, type WorkerRequest, type WorkerResponse } from '@pji-workbench/contracts'

import type { ImagingWorkerHost } from '../src/index.js'

/** Runs the real Worker host behind the client, without a Worker. */
export class HostWorker extends EventTarget {
  /** Called when the host is done and before the client hears about it. */
  beforeAnswer?: (kind: WorkerResponse['kind']) => void

  constructor(readonly host: ImagingWorkerHost) {
    super()
  }
  postMessage(message: unknown): void {
    void this.host.handle(message).then(({ response }) => {
      this.beforeAnswer?.(response.kind)
      this.dispatchEvent(new MessageEvent<WorkerResponse>('message', { data: response }))
    })
  }
  terminate(): void {
    void this.host.dispose()
  }
}

/** The request to open the first file. The others are its companions. */
export function openRequest(files: readonly File[], requestId = 'open'): WorkerRequest {
  return rpcRequest(requestId, 'source.open-local', {
    generation: 1,
    primaryId: 'file-0',
    files: files.map((file, index) => ({
      id: `file-${index}`,
      name: file.name,
      size: file.size,
      type: file.type,
      lastModified: file.lastModified,
      blob: file,
    })),
  })
}

/** An ENVI cube with one band after the other. A sample is 1000 * band + 10 * y + x. */
export function enviFiles(size: {
  width: number
  height: number
  bands: number
}): readonly [header: File, data: File] {
  const { width, height, bands } = size
  const header = [
    'ENVI',
    `samples = ${width}`,
    `lines = ${height}`,
    `bands = ${bands}`,
    'header offset = 0',
    'file type = ENVI Standard',
    'data type = 4',
    'interleave = bsq',
    'byte order = 0',
    'wavelength units = nm',
    `wavelength = {${Array.from({ length: bands }, (_, band) => 400 + 10 * band).join(', ')}}`,
    '',
  ].join('\n')
  const values = Float32Array.from(
    { length: width * height * bands },
    (_, i) =>
      1000 * Math.floor(i / (width * height)) + 10 * (Math.floor(i / width) % height) + (i % width),
  )
  return [
    new File([header], 'scan.hdr', { lastModified: 1 }),
    new File([values], 'scan.img', { lastModified: 1 }),
  ]
}

/** A gray TIFF with resolution tags, such as 271 per inch (2) or centimeter (3). A sample is y + x. */
export function grayTiff(perUnit: number, unit: 2 | 3, width = 2, height = 2): File {
  const pixels = 172
  const entries = [
    [256, 3, width],
    [257, 3, height],
    [258, 3, 8],
    [259, 3, 1],
    [262, 3, 1],
    [273, 4, pixels],
    [277, 3, 1],
    [278, 3, height],
    [279, 4, width * height],
    [282, 5, 160],
    [283, 5, 160],
    [296, 3, unit],
  ] as const
  const view = new DataView(new ArrayBuffer(pixels + width * height))
  view.setUint16(0, 0x4949)
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)
  view.setUint16(8, entries.length, true)
  entries.forEach(([tag, type, value], index) => {
    const at = 10 + 12 * index
    view.setUint16(at, tag, true)
    view.setUint16(at + 2, type, true)
    view.setUint32(at + 4, 1, true)
    view.setUint32(at + 8, value, true)
  })
  view.setUint32(160, perUnit, true)
  view.setUint32(164, 1, true)
  for (let index = 0; index < width * height; index += 1)
    view.setUint8(pixels + index, (Math.floor(index / width) + (index % width)) % 256)
  return new File([view.buffer], `gray-${perUnit}-${unit}.tif`)
}

/** A scan of 32 × 32 nm in steps of 1 nm, around a place 134 nm right and 138 nm below the zero. */
export function nanonisScan(): File {
  const header = [
    ':NANONIS_VERSION:',
    '2',
    ':SCAN_PIXELS:',
    '32 32',
    ':SCAN_RANGE:',
    '32e-9 32e-9',
    ':SCAN_OFFSET:',
    '134e-9 -138e-9',
    ':SCAN_ANGLE:',
    '0',
    ':SCAN_DIR:',
    'down',
    ':DATA_INFO:',
    'Index\tName\tUnit\tDirection\tCalibration\tOffset',
    '0\tHeight\tm\tforward\t1\t0',
    ':SCANIT_TYPE:',
    'FLOAT MSBFIRST',
    ':SCANIT_END:',
    '',
  ].join('\n')
  const samples = new DataView(new ArrayBuffer(32 * 32 * 4))
  for (let index = 0; index < 32 * 32; index += 1) samples.setFloat32(index * 4, index * 1e-12)
  return new File([header, new Uint8Array([0x1a, 0x04]), samples], 'scan.sxm')
}
