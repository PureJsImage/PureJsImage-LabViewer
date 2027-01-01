export const MAX_EXPORT_ROWS = 100_000
export const MAX_EXPORT_BYTES = 16 * 1_024 * 1_024

/** A saved file is named after the image that it came from: "gold-results.csv". */
export function exportName(source: string | undefined, ending: string): string {
  return `${(source ?? '').replace(/\.[^.]+$/u, '') || 'image'}-${ending}`
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}
