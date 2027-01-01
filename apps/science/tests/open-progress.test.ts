import { describe, expect, it } from 'vitest'
import { progressStyle, progressText } from '../src/app/open-progress.js'

const progress = (bytesRead: number, totalBytes: number) => ({
  generation: 1,
  bytesRead,
  totalBytes,
})

describe('the words for a file that opens', () => {
  it('names the unit once, and twice only when the two differ', () => {
    expect(progressText(progress(12_000_000, 145_000_000))).toBe('12 of 145 MB')
    expect(progressText(progress(987_000, 2_400_000))).toBe('987 kB of 2.4 MB')
    expect(progressText(progress(1_200_000, 2_400_000))).toBe('1.2 of 2.4 MB')
  })

  it('gives the bar the same part', () => {
    expect(progressStyle(progress(1, 4))).toEqual({ '--read': '25%' })
    expect(progressStyle(undefined)).toBeUndefined()
  })
})
