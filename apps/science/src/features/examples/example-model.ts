import type { CorpusFileV1, ExampleScenarioV1, ExampleViewV1 } from '@pji-workbench/test-corpus'

export const RECENT_EXAMPLES_KEY = 'pji-workbench.recent-examples.v1'

interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function readRecentExampleIds(storage: KeyValueStorage): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(RECENT_EXAMPLES_KEY) ?? '[]')
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string').slice(0, 6)
      : []
  } catch {
    return []
  }
}

export function rememberRecentExample(
  storage: KeyValueStorage,
  current: readonly string[],
  id: string,
): readonly string[] {
  const next = [id, ...current.filter((candidate) => candidate !== id)].slice(0, 6)
  storage.setItem(RECENT_EXAMPLES_KEY, JSON.stringify(next))
  return next
}

/** The groups of the library, in their order. The linked EDS files are no scenario. */
export const GROUPS = [
  'First examples',
  'Microscopy',
  'Spectra and EDS',
  'Generated, with known answers',
] as const
export type ExampleGroup = (typeof GROUPS)[number]

export function exampleGroup(scenario: ExampleScenarioV1): ExampleGroup {
  if (scenario.corpus !== undefined) return 'First examples'
  return scenario.source.kind === 'generated' ? 'Generated, with known answers' : 'Microscopy'
}

/** The card of the linked EDS files. Their numbers come from formulas, so they are known. */
export const LINKED_EDS = {
  group: 'Spectra and EDS',
  title: 'Linked EDS counts',
  facts: 'Image of 10 × 8 pixels, X-ray map of 5 × 4',
  task: 'Count X-rays in a region of the image',
  credit: 'Made from formulas by PureJsImage. No instrument data.',
  picture: '/examples/thumbnails/linked-eds.jpg',
  summary:
    'A small image and an EDAX map of the same field. The map is turned and has larger pixels. The Lab finds the map pixels under a region and adds their counts.',
  goals: [
    'Inspect the pair in the Analysis tab and read how well the two fit.',
    'Measure 704 counts at 1 keV and 44 at 1.5 keV in four map pixels.',
    'Draw another region and count again.',
  ],
  search: ['Linked EDS counts EDAX SPD SPC IPR GSF X-ray energy spectrum map elements region'],
} as const

/** True when every word of the search is somewhere in the texts. */
export function matchesSearch(query: string, texts: readonly string[]): boolean {
  const searchable = texts.join(' ').toLocaleLowerCase()
  return query
    .toLocaleLowerCase()
    .split(/\s+/u)
    .every((word) => searchable.includes(word))
}

export function filterExampleScenarios(
  scenarios: readonly ExampleScenarioV1[],
  query: string,
): readonly ExampleScenarioV1[] {
  return scenarios.filter((scenario) =>
    matchesSearch(query, [
      exampleGroup(scenario),
      scenario.title,
      scenario.summary,
      scenario.modality,
      scenario.vendor ?? '',
      scenario.format,
      ...Object.values(scenario.card),
      ...scenario.tags,
      ...scenario.learningGoals,
      ...scenario.workflows.flatMap(({ title, summary }) => [title, summary]),
    ]),
  )
}

/**
 * Files from the corpus come first, in the order of the manifest. In the other groups the
 * recently opened examples come first, then the rest by title.
 */
export function orderExampleScenarios(
  scenarios: readonly ExampleScenarioV1[],
  recent: readonly string[] = [],
): readonly ExampleScenarioV1[] {
  const rank = ({ id }: ExampleScenarioV1): number =>
    recent.includes(id) ? recent.indexOf(id) : recent.length
  return [...scenarios].sort((left, right) => {
    const group = GROUPS.indexOf(exampleGroup(left)) - GROUPS.indexOf(exampleGroup(right))
    if (group !== 0) return group
    if (left.corpus !== undefined) return 0
    return rank(left) - rank(right) || left.title.localeCompare(right.title)
  })
}

const LICENSE_WORDS: Readonly<Record<string, string>> = {
  'CC0-1.0': 'CC0',
  'CC-BY-4.0': 'CC BY 4.0',
  'PDM-1.0': 'public domain',
}

/** The words for a license that stand beside a name. */
export const licenseWords = (id: string): string => LICENSE_WORDS[id] ?? id

/**
 * The example that a file belongs to. A record can also name the original that its image was made
 * from. That original has a record of its own, so the record that opens the file comes first.
 */
export function exampleOfFile(
  scenarios: readonly ExampleScenarioV1[],
  isFile: (file: CorpusFileV1) => boolean,
): ExampleScenarioV1 | undefined {
  return (
    scenarios.find(({ source: { files } }) => files[0] !== undefined && isFile(files[0])) ??
    scenarios.find(({ source: { files } }) => files.some(isFile))
  )
}

/** The credit of a card in three parts: the license in the middle can be a link. */
export function splitCredit({
  card: { credit },
  license: { id },
}: Pick<ExampleScenarioV1, 'card' | 'license'>): readonly [string, string, string] {
  const words = licenseWords(id)
  const at = credit.indexOf(words)
  return at < 0
    ? [`${credit}, `, words, '']
    : [credit.slice(0, at), words, credit.slice(at + words.length)]
}

/** The size of the file that opens. A generated image is made on this device. */
export const downloadSize = ({ source }: Pick<ExampleScenarioV1, 'source'>): number =>
  source.files[0]?.sizeBytes ?? 0

/** What is on the screen, as far as the first task of an example can be done with it. */
export interface TaskProgress {
  readonly regions: number
  readonly plane: number | undefined
  readonly point: { readonly x: number; readonly y: number } | undefined
  /** Only for a paper: if a region or a stored picture is chosen. */
  readonly place: boolean | undefined
}

/** True when the first result of the example exists, so its task can go away. */
export function taskIsDone(view: ExampleViewV1 | undefined, now: TaskProgress): boolean {
  if (now.place !== undefined) return now.place
  if (view === undefined) return false
  if (view.point !== undefined)
    return now.point !== undefined && (now.point.x !== view.point.x || now.point.y !== view.point.y)
  if (view.tool === 'rectangle') return now.regions >= (view.regions ?? 1)
  return now.plane !== undefined && now.plane !== view.plane
}
