import {
  type CitationCheck,
  EvidenceError,
  type EvidenceNumber,
  formatValue,
} from '@pji-workbench/contracts'

const NUMBER_NAMES: Readonly<Record<string, string>> = {
  sample: 'Value',
  mean: 'Mean',
  minimum: 'Minimum',
  maximum: 'Maximum',
}

export const numberName = ({ kind }: EvidenceNumber) => NUMBER_NAMES[kind] ?? 'Number'

export function numberText({ unit, value }: EvidenceNumber, isFull = false): string {
  if (typeof value === 'number' && !isFull) return formatValue(value, unit)
  return unit === undefined ? String(value) : `${value} ${unit}`
}

/** "Mean 953.6 nm now", for the mark on the image. */
export function presentText(check: CitationCheck): string {
  return check.present === undefined
    ? 'No number here now'
    : `${numberName(check.present)} ${numberText(check.present)} now`
}

/** Why a chosen citation was not used. Then no file was compared with it. */
export function citationProblem(error: unknown): string {
  switch (error instanceof EvidenceError ? error.code : undefined) {
    case 'CITATION_TOO_NEW':
      return 'This citation was made with a newer version and cannot be checked here.'
    case 'CITATION_DAMAGED':
      return `${(error as EvidenceError).message} Nothing was checked.`
    case 'NOT_A_CITATION':
      return 'This is not a citation. Choose a file that was saved with Save citation.'
    default:
      return 'The citation could not be read. Nothing was checked.'
  }
}

interface Words {
  readonly title: string
  readonly text: string
}

/** The library allows these to differ in the last digits. The others are numbers of the file. */
const READ_FROM_FILE: ReadonlySet<string> = new Set(['sample', 'minimum', 'maximum', 'words'])
const LAST_DIGITS = 1e-9

function isSameValue(cited: EvidenceNumber, present: EvidenceNumber): boolean {
  const [then, now] = [cited.value, present.value]
  if (then === now) return true
  return (
    !READ_FROM_FILE.has(present.kind) &&
    typeof then === 'number' &&
    typeof now === 'number' &&
    Math.abs(then - now) <= LAST_DIGITS * Math.max(Math.abs(then), Math.abs(now))
  )
}

/** The number can be right when something else that the citation says about it is not. */
export const hasSameValue = ({ cited, present }: CitationCheck): boolean =>
  cited !== undefined && present !== undefined && isSameValue(cited, present)

function numberDifference(check: CitationCheck): string {
  const { cited, present } = check
  if (present === undefined) return 'it does not give this number'
  if (!hasSameValue(check)) return 'the number at the cited place is different'
  if (cited?.unit !== present.unit) return 'the unit of the number is different'
  return cited?.samples?.valid !== present.samples?.valid ||
    cited?.samples?.missing !== present.samples?.missing
    ? 'the number of samples is different'
    : 'other facts about the number are different'
}

/** What the library found different, the most important one first. */
function differencesOf(check: CitationCheck): readonly string[] {
  const { parts, pixels, value, words } = check.checks
  if (!check.placeFound) return ['it has no such place']
  return [
    ...(words === false ? ['the words at the cited place are different'] : []),
    ...(value === false ? [numberDifference(check)] : []),
    ...(parts === false ? ['the cited names do not fit this place'] : []),
    ...(pixels === false ? ['the pixels at the cited place are different'] : []),
  ]
}

const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`

/**
 * The words for an answer. They never say more than the library does, and they name every difference
 * that it found. `what` is the cited thing: a number of a data file, or a picture of a paper.
 */
export function verdictWords(check: CitationCheck, what = 'number'): Words {
  const { checks, placeFound, verdict } = check
  const { file, pixels, value } = checks
  const isSame = (what === 'number' ? value : pixels) === true
  if (verdict === 'yes')
    return {
      title: 'This file matches the citation',
      text: [
        `${[
          'Same file',
          ...(pixels === true ? ['same pixels'] : []),
          ...(isSame ? [`same ${what}`] : []),
        ].join(', ')}.`,
        // Another version of the library can draw a place a little differently.
        ...(pixels === false ? ['The pixels at the cited place are only nearly the same.'] : []),
      ].join(' '),
    }
  const [first, ...others] = differencesOf(check)
  /** Something that the citation says about its number is wrong, and the number is not. */
  const isOnlyAbout = placeFound && value === false && hasSameValue(check)
  const itself = isOnlyAbout ? ['The number itself is the same.'] : []
  const more = [...itself, ...others.map(sentence)]
  if (verdict === 'no')
    return {
      title: 'This file does not match the citation',
      text: [
        `${file ? 'It is the cited file, but' : 'It is another file, and'} ${first ?? 'the place does not fit the citation'}.`,
        ...itself,
        `The ${isOnlyAbout ? 'citation' : `cited ${what}`} is not confirmed.`,
        ...others.map(sentence),
      ].join(' '),
    }
  const isPixels = placeFound && pixels === false
  if (file)
    return {
      title: isPixels
        ? 'The pixels at the cited place are different'
        : 'The cited place could not be checked completely',
      text: [
        first === undefined
          ? `It is the cited file${isSame ? `, with the same ${what}` : ''}.`
          : `It is the cited file, but ${first}.`,
        ...more,
      ].join(' '),
    }
  return {
    title: isPixels
      ? 'Another file with different pixels'
      : placeFound && isSame
        ? `Another file with the same ${what}`
        : 'The citation is not confirmed',
    text: [
      'The SHA-256 is different.',
      ...(first === undefined ? [] : [sentence(first)]),
      ...more,
      isSame && placeFound
        ? `The cited place gives the same ${what}, but this is not the cited file.`
        : 'This is not the cited file.',
    ].join(' '),
  }
}
