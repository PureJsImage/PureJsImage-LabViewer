import type { CitationCheck, CitationContent } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import {
  citationFileName,
  citationFileText,
  type LabBlock,
  labPixelSize,
  readLabBlock,
} from '../src/features/citation/lab-block.js'
import { regionText } from '../src/features/citation/region-text.js'
import { answerOf } from '../src/features/citation/useRegionCitations.js'
import { presentText, verdictWords } from '../src/features/evidence/citation-words.js'
import { pixelSize, shapeFacts } from '../src/features/measure/region-shape.js'

const content: CitationContent = {
  file: { name: 'a.gsf', bytes: 10, sha256: 'ab' },
  at: {},
  size: { width: 4, height: 4 },
  place: { x: 0, y: 0, width: 2, height: 2 },
  value: { kind: 'mean', value: 663.1775114999878 },
  notes: [],
  madeBy: 'purejsimage 0.34.0',
}
const check = (next: Partial<CitationCheck>): CitationCheck => ({
  verdict: 'yes',
  reason: 'The reason of the library.',
  content,
  checks: { file: true },
  placeFound: true,
  ...next,
})
const citation = { citation: 1 }

describe('the answer to Cite', () => {
  it('gives a citation only for a yes', () => {
    expect(answerOf({ citation, check: check({}) }, 663.1775114999878, undefined)).toMatchObject({
      state: 'checked',
      checked: { citation, value: 663.1775114999878, stored: false },
    })
    for (const verdict of ['no', 'unclear'] as const)
      expect(answerOf({ citation, check: check({ verdict }) }, 1, undefined)).toEqual({
        state: 'refused',
        message: 'No citation was made. The reason of the library.',
      })
    expect(answerOf({ check: check({}) }, 1, undefined).state).toBe('refused')
  })

  it('names both numbers when the second reading gives another one', () => {
    const refused = (value: number, shown: number, unit?: string) =>
      answerOf(
        {
          check: check({
            verdict: 'no',
            cited: { kind: 'mean', value: shown },
            present: { kind: 'mean', value },
          }),
        },
        shown,
        unit,
      )
    expect(refused(663.1, 663.2)).toEqual({
      state: 'refused',
      message: 'No citation was made. The second reading gave 663.1, the Lab shows 663.2.',
    })
    expect(refused(1e-9, 2e-9, 'm')).toMatchObject({
      message: 'No citation was made. The second reading gave 1 nm, the Lab shows 2 nm.',
    })
    // Four digits would show the same number twice.
    expect(refused(1.00001, 1.00002, 'nm')).toMatchObject({
      message:
        'No citation was made. The second reading gave 1.00001 nm, the Lab shows 1.00002 nm.',
    })
    expect(refused(663.17751, 663.17752)).toMatchObject({
      message: 'No citation was made. The second reading gave 663.17751, the Lab shows 663.17752.',
    })
  })
})

describe('the words for an opened citation', () => {
  const title = (next: Partial<CitationCheck>) => verdictWords(check(next)).title
  const text = (next: Partial<CitationCheck>) => verdictWords(check(next)).text
  const number = { kind: 'mean', value: 1 } as const

  it('follows the library and never says more', () => {
    const all = { file: true, pixels: true, value: true }
    expect(title({ checks: all })).toBe('This file matches the citation')
    expect(text({ checks: all, present: number })).toBe('Same file, same pixels, same number.')
    expect(text({ checks: { file: true, pixels: true } })).toBe('Same file, same pixels.')
    expect(title({ verdict: 'unclear', checks: { file: false, value: true } })).toBe(
      'Another file with the same number',
    )
    expect(title({ verdict: 'unclear', checks: { file: false } })).toBe(
      'The citation is not confirmed',
    )
    for (const checks of [{ file: true }, { file: true, value: true }])
      expect(title({ verdict: 'unclear', checks })).toBe(
        'The cited place could not be checked completely',
      )
    for (const checks of [
      { file: false, value: false },
      { file: true, value: false },
    ])
      expect(title({ verdict: 'no', checks })).toBe('This file does not match the citation')
  })

  it('says what is different', () => {
    const numbers = { cited: number, present: { ...number, value: 2 } }
    expect(text({ verdict: 'no', checks: { file: false, value: false }, ...numbers })).toBe(
      'It is another file, and the number at the cited place is different. The cited number is not confirmed.',
    )
    expect(text({ verdict: 'no', checks: { file: true, value: false }, ...numbers })).toBe(
      'It is the cited file, but the number at the cited place is different. The cited number is not confirmed.',
    )
    expect(text({ verdict: 'no', checks: { file: true, value: false } })).toBe(
      'It is the cited file, but it does not give this number. The cited number is not confirmed.',
    )
    expect(text({ verdict: 'no', checks: { file: false }, placeFound: false })).toBe(
      'It is another file, and it has no such place. The cited number is not confirmed.',
    )
  })

  it('names the number of the open file for the mark on the image', () => {
    expect(presentText(check({ present: { kind: 'mean', value: 9.536e-7, unit: 'm' } }))).toBe(
      'Mean 953.6 nm now',
    )
    expect(presentText(check({}))).toBe('No number here now')
  })
})

describe('the block of the Lab', () => {
  const lab: LabBlock = {
    kind: 'Data file',
    region: 'Rectangle 1',
    pixelSize: { across: 20.25, down: 20.25, unit: 'pm', from: 'file' },
    credit: 'Somebody, CC BY 4.0',
  }

  it('comes back from the saved file, and leaves the JSON of the library alone', () => {
    const saved = JSON.parse(citationFileText({ citation: 1, size: [4, 4] }, lab))
    expect(readLabBlock(saved.lab)).toEqual(lab)
    const { lab: _lab, ...library } = saved
    expect(library).toEqual({ citation: 1, size: [4, 4] })
  })

  it('leaves out every part that is not right', () => {
    for (const value of [undefined, null, 'text', [], {}, { kind: 'Paper' }])
      expect(readLabBlock(value)).toBeUndefined()
    const size = { across: 1, down: 1, unit: 'nm', from: 'file' }
    for (const pixelSize of [
      1,
      { ...size, across: -1 },
      { ...size, down: '1' },
      { ...size, across: Number.POSITIVE_INFINITY },
      { ...size, unit: '' },
      { ...size, unit: 'n'.repeat(1_001) },
      { ...size, from: 'the library' },
    ])
      expect(readLabBlock({ kind: 'Data file', region: 7, pixelSize, credit: '  ' })).toEqual({
        kind: 'Data file',
      })
  })

  it('keeps two units when the axes have two', () => {
    const size = { across: { step: 2, unit: 'nm' }, down: { step: 3, unit: 'eV' } }
    expect(labPixelSize(size, 'person')).toEqual({
      across: 2,
      down: 3,
      unit: 'nm',
      unitDown: 'eV',
      from: 'person',
    })
  })

  it.each([
    ['image_7.mi', 'Rectangle 1', 'image_7-rectangle-1.citation.json'],
    ['../../a b.tif', 'Punkt Ä/1', 'a-b-punkt-ä-1.citation.json'],
    ['.hidden', '???', 'hidden-place.citation.json'],
  ])('names the file after %s and the region', (file, region, name) => {
    expect(citationFileName(file, region)).toBe(name)
  })
})

describe('Copy as text', () => {
  const rectangle = { kind: 'rectangle', x: 340, y: 560, width: 96, height: 96 } as const
  const size = pixelSize(
    ['x', 'y'].map((id) => ({
      id,
      kind: 'space',
      length: 1_024,
      unit: 'm',
      coordinates: { type: 'linear', origin: 0, step: 2.025e-11 },
    })),
    ['x', 'y'],
  )
  const file = { kind: 'Data file', name: 'a.gsf', bytes: 10, sha256: 'ab' }
  const end = { source: 'a.gsf', version: '0.34.0' }

  it('has the words of the design', () => {
    expect(
      regionText({
        geometry: rectangle,
        facts: shapeFacts(rectangle, size),
        value: { value: 663.1775114999878, samples: 9216, missing: 0 },
        pixelSize: '20.25 pm per pixel, from the file',
        plane: [],
        file,
        ...end,
      }),
    ).toBe(
      'Mean 663.1775114999878 (no unit in the file), 9216 samples, none missing. Rectangle: x 340, y 560, width 96, height 96 px, pixels count from 0. 1.944 × 1.944 nm at 20.25 pm per pixel, from the file. Data file a.gsf, 10 bytes, SHA-256 ab. Read with PureJsImage Lab, purejsimage 0.34.0.',
    )
  })

  it('names the plane, the result and missing samples, and claims no size that is not there', () => {
    const point = { kind: 'point', point: { x: 2.5, y: 7.9 } } as const
    expect(
      regionText({
        geometry: point,
        facts: shapeFacts(point, undefined),
        value: { value: -1.892e-8, samples: 1, missing: 0 },
        unit: 'm',
        plane: ['Height', 'z 3 of 12'],
        result: 'filtered image',
        ...end,
      }),
    ).toBe(
      'Value -1.892e-8 m. Point: x 2, y 7, pixels count from 0. Plane: Height, z 3 of 12. Measured in a result of the Lab: filtered image. From a.gsf. Read with PureJsImage Lab, purejsimage 0.34.0.',
    )
    const text = regionText({
      geometry: rectangle,
      facts: shapeFacts(rectangle, undefined),
      value: { samples: 0, missing: 400 },
      plane: [],
      file,
      ...end,
    })
    expect(text).toContain('No valid number here. All 400 samples are missing or not finite.')
    expect(text).not.toMatch(/nm|µm|per pixel/u)
  })
})
