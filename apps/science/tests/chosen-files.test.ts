import { describe, expect, it } from 'vitest'
import { gsfFile, paperPdf } from '../../../packages/imaging/tests/evidence-files.js'
import { sortChosenFiles } from '../src/app/chosen-files.js'

const citation = new File(['\uFEFF {"citation": 1, "file": {}}'], 'saved.txt')
const paper = new File([paperPdf()], 'paper.dat')
const image = new File([gsfFile()], 'ramp.pdf')
const companion = new File([gsfFile(2)], 'other.gsf')

describe('sortChosenFiles', () => {
  it('goes by the content of each file and not by its name', async () => {
    expect(await sortChosenFiles([citation])).toEqual({ kind: 'citation', citation })
    expect(await sortChosenFiles([paper])).toEqual({ kind: 'paper', paper })
    expect(await sortChosenFiles([citation, paper])).toEqual({ kind: 'paper', paper, citation })
    expect(await sortChosenFiles([image])).toEqual({ kind: 'images', files: [image] })
    const sorted = await sortChosenFiles([image, citation, companion])
    expect(sorted).toEqual({ kind: 'images', files: [image, companion], citation })
  })

  it('leaves every JSON that is no citation to the readers', async () => {
    const texts = ['{"ElementCounts": [1]}', '{"citation": ', '["citation"]', '{}', '']
    for (const text of texts) {
      const file = new File([text], 'saved.citation.json')
      expect(await sortChosenFiles([file])).toEqual({ kind: 'images', files: [file] })
    }
    const large = new File([`{"citation": 1, "more": "${'x'.repeat(1_000_000)}"}`], 'large.json')
    expect(await sortChosenFiles([large])).toEqual({ kind: 'images', files: [large] })
  })

  it('keeps an inventory and files that cannot be read', async () => {
    const inventory = new File(['{}'], 'inventory.json')
    expect(await sortChosenFiles([inventory])).toEqual({ kind: 'inventory', file: inventory })
    const gone = new File(['x'], 'gone.gsf')
    gone.slice = () => {
      throw new Error('The file is gone')
    }
    expect(await sortChosenFiles([gone])).toEqual({ kind: 'images', files: [gone] })
  })
})
