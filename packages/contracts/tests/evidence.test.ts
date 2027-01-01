import { describe, expect, it } from 'vitest'

import {
  EVIDENCE_LIMITS,
  EVIDENCE_SCHEMA_VERSION,
  EvidenceError,
  validateEvidenceRequest,
} from '../src/index.js'

const message = (kind: string, payload: unknown) => ({
  schemaVersion: EVIDENCE_SCHEMA_VERSION,
  requestId: 'request',
  kind,
  payload,
})
const file = { name: 'paper.pdf', blob: new Blob(['x']) }
const place = {
  dataset: 0,
  axes: [
    { id: 'x', length: 6 },
    { id: 'y', length: 5 },
    { id: 'frequency', length: 4 },
  ],
  components: 1,
  displayAxes: ['x', 'y'],
  fixedIndices: [{ axisId: 'frequency', index: 3 }],
  component: 0,
  region: { x: 1, y: 2, width: 3, height: 2 },
  measure: 'mean',
  shown: 12.5,
}
const data = (change: object) =>
  message('cite', { kind: 'data', file, place: { ...place, ...change } })

function codeOf(value: unknown): string | undefined {
  try {
    validateEvidenceRequest(value)
    return undefined
  } catch (error) {
    return error instanceof EvidenceError ? error.code : String(error)
  }
}

describe('validateEvidenceRequest', () => {
  it('accepts each call and drops fields that the contract does not know', () => {
    const region = { x: 0, y: 0, width: 10, height: 10 }
    const calls = [
      message('paper.open', { paperId: 'a', file }),
      message('paper.draw', { paperId: 'a', page: 1, width: 800, region, priority: 'visible' }),
      message('paper.pictures', { paperId: 'a' }),
      message('paper.picture', { paperId: 'a', picture: 0, fit: { width: 9, height: 9 } }),
      message('paper.text', { paperId: 'a', page: 2 }),
      message('paper.close', { paperId: 'a' }),
      message('citation.read', { citation: '{}' }),
      message('cite', { kind: 'page-region', paperId: 'a', page: 1, area: { ...region, x: 0.5 } }),
      message('cite', { kind: 'stored-picture', paperId: 'a', picture: 3 }),
      data({}),
      message('check', { citation: {}, source: { kind: 'paper', paperId: 'a' } }),
      message('check', { citation: '{}', source: { kind: 'file', file } }),
      message('request.cancel', { targetRequestId: 'other' }),
    ]
    for (const call of calls) expect(validateEvidenceRequest(call)).toEqual(call)
    expect(
      validateEvidenceRequest(message('paper.pictures', { paperId: 'a', url: 'https://x.test' })),
    ).toEqual(message('paper.pictures', { paperId: 'a' }))
  })

  it('names what is wrong', () => {
    expect(codeOf(null)).toBe('INVALID_PAYLOAD')
    expect(codeOf({ ...message('paper.close', { paperId: 'a' }), schemaVersion: 2 })).toBe(
      'INVALID_MESSAGE',
    )
    expect(codeOf(message('paper.print', {}))).toBe('INVALID_MESSAGE')
    expect(codeOf(message('paper.open', { paperId: 'a', file: { name: 'a', blob: {} } }))).toBe(
      'INVALID_PAYLOAD',
    )
    const draw = { paperId: 'a', page: 1, width: 800, priority: 'visible' }
    expect(codeOf(message('paper.draw', draw))).toBeUndefined()
    for (const change of [
      { page: 0 },
      { page: 1.5 },
      { width: 0 },
      { width: Number.NaN },
      { priority: 'now' },
      { region: { x: -1, y: 0, width: 1, height: 1 } },
      { region: { x: 0, y: 0, width: 0, height: 1 } },
    ])
      expect(codeOf(message('paper.draw', { ...draw, ...change }))).toBe('INVALID_PAYLOAD')
    expect(
      codeOf(
        message('paper.draw', { ...draw, region: { x: 0, y: 0, width: 5_000, height: 5_000 } }),
      ),
    ).toBe('LIMIT_EXCEEDED')
    expect(codeOf(message('citation.read', { citation: 5 }))).toBe('INVALID_PAYLOAD')
    expect(
      codeOf(
        message('citation.read', { citation: ' '.repeat(EVIDENCE_LIMITS.maxCitationLength + 1) }),
      ),
    ).toBe('NOT_A_CITATION')
  })

  it('takes only a place that lies in its dataset', () => {
    expect(codeOf(data({}))).toBeUndefined()
    for (const change of [
      { axes: [{ id: 'x', length: 6 }] },
      { axes: [...place.axes, { id: 'x', length: 2 }] },
      { displayAxes: ['x', 'x'] },
      { displayAxes: ['x', 'depth'] },
      { fixedIndices: [] },
      { fixedIndices: [{ axisId: 'frequency', index: 4 }] },
      { fixedIndices: [{ axisId: 'y', index: 0 }] },
      { component: 1 },
      { region: { x: 4, y: 2, width: 3, height: 2 } },
      { region: { x: 1, y: 4, width: 3, height: 2 } },
      { measure: 'median' },
      { measure: 'sample' },
      { shown: Number.NaN },
      { shown: '12.5' },
    ])
      expect(codeOf(data(change)), JSON.stringify(change)).toBe('INVALID_PAYLOAD')
  })
})
