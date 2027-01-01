import { createBuiltInScriptStudioExamples } from '@pji-workbench/scripts/examples'
import { enabledExampleScenarios } from '@pji-workbench/test-corpus'
import { describe, expect, it, vi } from 'vitest'

import {
  exampleGroup,
  exampleOfFile,
  filterExampleScenarios,
  orderExampleScenarios,
  RECENT_EXAMPLES_KEY,
  readRecentExampleIds,
  rememberRecentExample,
  splitCredit,
  taskIsDone,
} from '../src/features/examples/example-model.js'
import { atPlane } from '../src/features/examples/example-view.js'

class MemoryStorage {
  readonly #values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.#values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.#values.set(key, value)
  }
}

describe('example gallery model', () => {
  it('resolves every workflow with a script to a tested Script Studio artifact', async () => {
    const builtIns = await createBuiltInScriptStudioExamples()
    const byId = new Map(builtIns.map((example) => [example.id, example]))
    for (const scenario of enabledExampleScenarios()) {
      for (const workflow of scenario.workflows) {
        // The steps for a paper are done by hand. paper-app.spec.ts does them in a browser.
        if (workflow.artifactKind === 'steps') {
          expect(scenario.id).toBe('takehara.plos-0232992')
          continue
        }
        expect(byId.has(workflow.artifactId)).toBe(true)
        const artifact = byId.get(workflow.artifactId)
        expect(artifact?.tests.length).toBeGreaterThan(0)
        expect(artifact?.tests.every(({ fixtureId }) => fixtureId === scenario.id)).toBe(true)
        expect(workflow.expected.length).toBeGreaterThan(0)
      }
    }
  })

  it('describes each file with the record that opens it', () => {
    const scenarios = enabledExampleScenarios()
    const of = (path: string) => exampleOfFile(scenarios, (file) => file.path === path)
    for (const scenario of scenarios) {
      const [file] = scenario.source.files
      if (file?.path !== undefined) expect(of(file.path)?.id).toBe(scenario.id)
    }
    // The record of the gray copy names this JPEG too, as the image that it was made from.
    const jpeg = of('examples/real/e-coli-sem.jpg')
    expect(jpeg?.id).toBe('cdc.ecoli-sem-jpeg')
    expect(jpeg?.summary).not.toContain('gray copy')
    expect(jpeg?.license.attribution).toContain('original JPEG')
    // An original without a record of its own still has its credit.
    expect(of('examples/real/hhv6-em.jpg')?.id).toBe('nci.hhv6-em')
    expect(of('elsewhere.jpg')).toBeUndefined()
  })

  it('finds examples by their kind, format, maker, task and learning goals', () => {
    const find = (query: string) =>
      filterExampleScenarios(enabledExampleScenarios(), query).map(({ id }) => id)
    expect(find('radial peaks')).toEqual(['generated.periodic-lattice'])
    expect(find('AFM synthetic GSF generator roughness')).toEqual(['generated.afm-tilted-surface'])
    expect(find('  FITS  ')).toEqual(['cordiner.titan-ch3cn'])
    expect(find('pdf')).toEqual(['takehara.plos-0232992'])
    expect(find('Aperio')).toEqual([])
    expect(find(' ')).toHaveLength(enabledExampleScenarios().length)
  })

  it('persists bounded, deduplicated recent example identities without source bytes', () => {
    const storage = new MemoryStorage()
    let current: readonly string[] = []
    for (let index = 0; index < 8; index += 1)
      current = rememberRecentExample(storage, current, `generated.example-${index}`)
    current = rememberRecentExample(storage, current, 'generated.example-5')
    expect(readRecentExampleIds(storage)).toEqual([
      'generated.example-5',
      'generated.example-7',
      'generated.example-6',
      'generated.example-4',
      'generated.example-3',
      'generated.example-2',
    ])
    expect(storage.getItem(RECENT_EXAMPLES_KEY)).not.toContain('sourceBytes')
  })

  it('recovers safely from malformed recent metadata', () => {
    const storage = new MemoryStorage()
    storage.setItem(RECENT_EXAMPLES_KEY, '{not-json')
    expect(readRecentExampleIds(storage)).toEqual([])
  })
})

describe('example gallery order', () => {
  it('lists the corpus examples first and groups the rest', () => {
    const ordered = orderExampleScenarios(enabledExampleScenarios())
    expect(ordered.slice(0, 5).map(({ title }) => title)).toEqual([
      'Gold nanoparticles',
      'Step height grid',
      'Titan, seen by ALMA',
      'Petal cells in a paper',
      'Microtubules in a HeLa cell',
    ])
    expect([...new Set(ordered.map(exampleGroup))]).toEqual([
      'First examples',
      'Microscopy',
      'Generated, with known answers',
    ])
  })
})

describe('example credits', () => {
  it('splits every credit at the name of its license, which becomes a link', () => {
    for (const scenario of enabledExampleScenarios()) {
      const [before, license, after] = splitCredit(scenario)
      expect(scenario.card.credit, scenario.id).toBe(before + license + after)
      expect(['CC0', 'CC BY 4.0', 'public domain'], scenario.id).toContain(license)
    }
  })
})

describe('the first task of an example', () => {
  const nothing = { regions: 0, plane: 9, point: undefined, place: undefined }

  it('stays until a region is drawn', () => {
    const view = { tool: 'rectangle' } as const
    expect(taskIsDone(view, nothing)).toBe(false)
    expect(taskIsDone(view, { ...nothing, plane: 3 })).toBe(false)
    expect(taskIsDone(view, { ...nothing, regions: 1 })).toBe(true)
    // A height is the difference of two regions.
    expect(taskIsDone({ ...view, regions: 2 }, { ...nothing, regions: 1 })).toBe(false)
    expect(taskIsDone({ ...view, regions: 2 }, { ...nothing, regions: 2 })).toBe(true)
  })

  it('stays until another pixel than the first one gives a spectrum', () => {
    const view = { plane: 9, point: { x: 24, y: 38 }, tool: 'move' } as const
    expect(taskIsDone(view, nothing)).toBe(false)
    expect(taskIsDone(view, { ...nothing, point: { x: 24, y: 38 } })).toBe(false)
    expect(taskIsDone(view, { ...nothing, point: { x: 24, y: 39 } })).toBe(true)
  })

  it('stays until another plane is shown', () => {
    const view = { plane: 9, tool: 'move' } as const
    expect(taskIsDone(view, nothing)).toBe(false)
    expect(taskIsDone(view, { ...nothing, plane: 10 })).toBe(true)
  })

  it('stays until a place of the paper is chosen', () => {
    const view = { plane: 3, tool: 'rectangle' } as const
    expect(taskIsDone(view, { ...nothing, place: false })).toBe(false)
    expect(taskIsDone(view, { ...nothing, place: true })).toBe(true)
  })

  it('stays for an example without a view', () => {
    expect(taskIsDone(undefined, { ...nothing, regions: 1 })).toBe(false)
  })
})

describe('the view of an example', () => {
  const opened = (length: number) => ({
    source: {} as Parameters<typeof atPlane>[1]['source'],
    dataset: {
      handleId: 'dataset-1',
      generation: 4,
      selection: { displayAxes: ['x', 'y'], fixedIndices: [{ axisId: 'freq', index: 0 }] },
      dataset: { axes: [{ id: 'freq', length }] },
    } as unknown as Parameters<typeof atPlane>[1]['dataset'],
  })

  it('sets the plane in the Worker before the image is shown', async () => {
    const client = { setPlane: vi.fn(async () => undefined) }
    const shown = await atPlane(client, opened(131), { plane: 9 })
    expect(shown.dataset.selection.fixedIndices).toEqual([{ axisId: 'freq', index: 9 }])
    expect(client.setPlane).toHaveBeenCalledExactlyOnceWith('dataset-1', 4, shown.dataset.selection)
  })

  it('leaves an image without that plane as it is', async () => {
    const client = { setPlane: vi.fn(async () => undefined) }
    const before = opened(9)
    expect(await atPlane(client, before, { plane: 9 })).toBe(before)
    expect(await atPlane(client, before, undefined)).toBe(before)
    expect(client.setPlane).not.toHaveBeenCalled()
  })
})
