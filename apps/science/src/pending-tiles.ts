// Resizing can select the same tile again before the Worker acknowledges cancellation.
export class PendingTiles {
  readonly #pending = new Map<string, AbortController>()

  start(id: string): AbortSignal | undefined {
    if (this.#pending.has(id)) return
    const controller = new AbortController()
    this.#pending.set(id, controller)
    return controller.signal
  }

  finish(id: string, signal: AbortSignal): void {
    // A late response must leave the replacement request alone.
    if (this.#pending.get(id)?.signal === signal) this.#pending.delete(id)
  }

  get idle(): boolean {
    return this.#pending.size === 0
  }

  retain(tiles: ReadonlySet<string>, overlays: ReadonlySet<string>): void {
    for (const [id, controller] of this.#pending) {
      if (tiles.has(id) || overlays.has(id)) continue
      this.#pending.delete(id)
      controller.abort()
    }
  }

  clear(): void {
    for (const controller of this.#pending.values()) controller.abort()
    this.#pending.clear()
  }
}
