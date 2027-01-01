import { describe, expect, it } from 'vitest'
import { findCommands } from '../src/index.js'

const COMMANDS = [
  { id: 'undo', label: 'Undo', disabled: true },
  { id: 'open', label: 'Open files', keywords: 'Open local source' },
  { id: 'sharpen', label: 'Sharpen (unsharp mask)', keywords: 'operation Unsharp mask' },
  { id: 'mask', label: 'Mask files', keywords: 'open threshold' },
]
const ids = (query: string) => findCommands(COMMANDS, query).map(({ id }) => id)

describe('the search of commands', () => {
  it('shows all of them without a query, and what does not work now at the end', () => {
    expect(ids('  ')).toEqual(['open', 'sharpen', 'mask', 'undo'])
  })

  it('needs every word, in any order and any case', () => {
    expect(ids('MASK unsharp')).toEqual(['sharpen'])
    expect(ids('mask zebra')).toEqual([])
  })

  it('puts a command with the words in its name before one that only has them as keywords', () => {
    expect(ids('open')).toEqual(['open', 'mask'])
  })
})
