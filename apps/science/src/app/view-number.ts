/**
 * One number for what the image area shows. It rises when a file opens, closes, is switched or
 * reopened, and when the plane changes. An answer that was asked for an older number is dropped.
 */
export interface ViewNumber {
  /** Call this when the view changes. Answers for the view before no longer arrive. */
  raise(): void
  /** Run `answer` only while the view is still the one of this call. */
  only<Arguments extends readonly unknown[]>(
    answer: (...values: Arguments) => void,
  ): (...values: Arguments) => void
}

export function createViewNumber(): ViewNumber {
  let current = 0
  return {
    raise: () => {
      current += 1
    },
    only: (answer) => {
      const asked = current
      return (...values) => {
        if (asked === current) answer(...values)
      }
    },
  }
}
