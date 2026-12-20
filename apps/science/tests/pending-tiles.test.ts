import { expect, it } from 'vitest'
import { PendingTiles } from '../src/pending-tiles.js'

it('requests the first tile again when two resizes precede the cancellation reply', () => {
  const requests = new PendingTiles()
  const first = requests.start('A')
  const second = requests.start('B')
  if (!first || !second) throw new Error('Expected two tile requests')
  requests.retain(new Set(['B']), new Set())
  expect(first.aborted).toBe(true)
  expect(second.aborted).toBe(false)

  const replacement = requests.start('A')
  if (!replacement) throw new Error('A must be available again before its first reply')
  requests.retain(new Set(['A']), new Set())
  expect(second.aborted).toBe(true)
  requests.finish('A', first)
  requests.finish('B', second)
  expect(requests.start('A')).toBeUndefined()
  expect(replacement.aborted).toBe(false)
  expect(requests.idle).toBe(false)
  requests.finish('A', replacement)
  expect(requests.idle).toBe(true)
})

it('retains visible overlays and cancels them when the viewport closes', () => {
  const requests = new PendingTiles()
  const overlay = requests.start('overlay')
  requests.retain(new Set(), new Set(['overlay']))
  expect(overlay?.aborted).toBe(false)
  requests.clear()
  expect(overlay?.aborted).toBe(true)
  expect(requests.idle).toBe(true)
})
