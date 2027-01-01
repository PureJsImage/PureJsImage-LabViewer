/** The whole file is in memory while its digest is made. */
const MAX_HASHED_BYTES = 512 * 1_024 * 1_024

const known = new WeakMap<Blob, Promise<string>>()

async function digest(file: Blob): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** All 64 digits, or nothing for a file that is too large to read at once. */
export function sha256Of(file: Blob): Promise<string> | undefined {
  if (file.size > MAX_HASHED_BYTES) return undefined
  const before = known.get(file)
  if (before !== undefined) return before
  const made = digest(file)
  known.set(file, made)
  made.catch(() => known.delete(file))
  return made
}

/** "010d70fb1707…" */
export function shortHash(sha256: string): string {
  return `${sha256.slice(0, 12)}…`
}
