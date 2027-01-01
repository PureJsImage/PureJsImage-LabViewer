import { type CitationCheck, type EvidenceNumber, formatValue } from '@pji-workbench/contracts'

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

interface Words {
  readonly title: string
  readonly text: string
}

/** The words for an answer. They never say more than the library does. */
export function verdictWords({ checks, placeFound, present, verdict }: CitationCheck): Words {
  if (verdict === 'yes')
    return {
      title: 'This file matches the citation',
      text:
        present === undefined ? 'Same file, same pixels.' : 'Same file, same pixels, same number.',
    }
  if (verdict === 'unclear')
    return !checks.file && checks.value === true
      ? {
          title: 'Another file with the same number',
          text: 'The SHA-256 is different. The cited place gives the same number, but this is not the cited file.',
        }
      : {
          title: 'The citation is not confirmed',
          text: checks.file
            ? 'It is the same file, but the library is not sure that the place is the same.'
            : 'The SHA-256 is different, so this is not the cited file.',
        }
  const file = checks.file ? 'It is the same file' : 'It is another file'
  return {
    title: 'This file does not match the citation',
    text: !placeFound
      ? `${file}${checks.file ? ', but' : ', and'} it has no such place. The cited number is not confirmed.`
      : checks.value === false
        ? `${file}${checks.file ? ', but' : ', and'} the number at the cited place is different. The cited number is not confirmed.`
        : `${file}${checks.file ? ', but' : ', and'} the cited place is different. The citation is not confirmed.`,
  }
}
