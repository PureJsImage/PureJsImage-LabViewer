import type { CitationCheck, CitationContent, EvidenceNumber } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { verdictWords } from '../src/features/evidence/citation-words.js'

const mean = (value: number, valid = 9216): EvidenceNumber => ({
  kind: 'mean',
  value,
  samples: { valid, missing: 0 },
})
const content: CitationContent = {
  file: { name: 'a.gsf', bytes: 10, sha256: 'ab' },
  at: {},
  size: { width: 4, height: 4 },
  place: { x: 0, y: 0, width: 2, height: 2 },
  notes: [],
  madeBy: 'purejsimage 0.34.0',
}

const answers = [undefined, true, false] as const
const given = <Name extends string>(name: Name, value: boolean | undefined) =>
  (value === undefined ? {} : { [name]: value }) as { readonly [Key in Name]?: boolean }

/** Every combination that the contract allows, with the two numbers that fit to it. */
const combinations: readonly CitationCheck[] = (['yes', 'unclear', 'no'] as const).flatMap(
  (verdict) =>
    [true, false].flatMap((file) =>
      [true, false].flatMap((placeFound) =>
        answers.flatMap((words) =>
          answers.flatMap((pixels) =>
            answers.flatMap((parts) =>
              answers.map(
                (value): CitationCheck => ({
                  verdict,
                  reason: 'The reason of the library.',
                  checks: {
                    file,
                    ...given('words', words),
                    ...given('pixels', pixels),
                    ...given('parts', parts),
                    ...given('value', value),
                  },
                  placeFound,
                  ...(value === undefined
                    ? {}
                    : { cited: mean(1), present: mean(value ? 1 : 1.5) }),
                  content,
                  notes: [],
                }),
              ),
            ),
          ),
        ),
      ),
    ),
)

/** The library says "yes" only for the cited file, when nothing that it names is different. */
const canBe = ({ checks, placeFound, verdict }: CitationCheck) =>
  verdict !== 'yes' ||
  (checks.file &&
    placeFound &&
    checks.words !== false &&
    checks.parts !== false &&
    checks.value !== false)

describe.each(['number', 'page region', 'stored picture'])('a cited %s', (what) => {
  const all = combinations.filter(canBe)
  const wrong = (isTrue: (check: CitationCheck, title: string, text: string) => boolean) =>
    all.flatMap((check) => {
      const { text, title } = verdictWords(check, what)
      return isTrue(check, title, text)
        ? []
        : [
            `${check.verdict} ${JSON.stringify(check.checks)} ${check.placeFound}: ${title} / ${text}`,
          ]
    })

  it('covers every answer', () => {
    expect(all.length).toBeGreaterThan(600)
  })

  it('has a title that is true', () => {
    expect(
      wrong(({ checks, verdict }, title) => {
        if (verdict === 'yes') return title === 'This file matches the citation'
        if (verdict === 'no') return title === 'This file does not match the citation'
        return (
          !/matches|does not match/u.test(title) && (!/another file/iu.test(title) || !checks.file)
        )
      }),
    ).toEqual([])
    // Nothing is called the same when its pixels are others, or when nobody compared it.
    expect(
      wrong(
        ({ checks, placeFound }, title) =>
          !/same/iu.test(title) ||
          (checks.pixels !== false &&
            placeFound &&
            (what === 'number' ? checks.value : checks.pixels) === true),
      ),
    ).toEqual([])
  })

  it('has a text that is true', () => {
    expect(
      wrong(
        ({ checks }, _, text) =>
          /^(?:Same file|It is the cited file)/u.test(text) === checks.file &&
          /^It is another file|^The SHA-256 is different/u.test(text) === !checks.file,
      ),
    ).toEqual([])
    expect(
      wrong(
        ({ checks }, _, text) =>
          !/same pixels|pixels are the same/u.test(text) || checks.pixels === true,
      ),
    ).toEqual([])
    expect(
      wrong(({ checks }, _, text) => !/same number/u.test(text) || checks.value === true),
    ).toEqual([])
    expect(
      wrong(
        ({ checks }, _, text) =>
          !text.includes(`same ${what}`) ||
          (what === 'number' ? checks.value : checks.pixels) === true,
      ),
    ).toEqual([])
  })

  it('names every difference that the library found', () => {
    const says = (difference: RegExp, isSo: (check: CitationCheck) => boolean) =>
      wrong((check, title, text) => difference.test(`${title}. ${text}`) === isSo(check))
    expect(says(/no such place/u, ({ placeFound }) => !placeFound)).toEqual([])
    expect(
      says(/words at the cited place are different/u, ({ checks, placeFound }) =>
        placeFound ? checks.words === false : false,
      ),
    ).toEqual([])
    expect(
      says(/number at the cited place is different/u, ({ checks, placeFound }) =>
        placeFound ? checks.value === false : false,
      ),
    ).toEqual([])
    expect(
      says(/names do not fit/u, ({ checks, placeFound }) =>
        placeFound ? checks.parts === false : false,
      ),
    ).toEqual([])
    expect(
      says(
        /pixels at the cited place are (?:different|only nearly)/u,
        ({ checks, placeFound }) => placeFound && checks.pixels === false,
      ),
    ).toEqual([])
  })
})

describe('a number that is the same', () => {
  const check = (cited: EvidenceNumber, present: EvidenceNumber): CitationCheck => ({
    verdict: 'no',
    reason: 'The reason of the library.',
    checks: { file: true, pixels: true, value: false },
    placeFound: true,
    cited,
    present,
    content,
    notes: [],
  })
  const text = (cited: EvidenceNumber, present: EvidenceNumber) =>
    verdictWords(check(cited, present)).text

  it('is not called different when only the facts about it differ', () => {
    expect(text(mean(663.1775, 9000), mean(663.1775))).toBe(
      'It is the cited file, but the number of samples is different. The number itself is the same. The citation is not confirmed.',
    )
    expect(text({ ...mean(663.1775), unit: 'nm' }, mean(663.1775))).toBe(
      'It is the cited file, but the unit of the number is different. The number itself is the same. The citation is not confirmed.',
    )
    expect(text(mean(663.1775), mean(663.1775))).toBe(
      'It is the cited file, but other facts about the number are different. The number itself is the same. The citation is not confirmed.',
    )
    // The library allows the last digits of a mean to differ, and no digit of a stored value.
    expect(text(mean(663.1775114999878, 9000), mean(663.1775114999879))).toContain(
      'The number itself is the same.',
    )
    expect(
      text(
        { kind: 'sample', value: 663.1775114999878 },
        { kind: 'sample', value: 663.1775114999879 },
      ),
    ).toContain('the number at the cited place is different')
  })
})
