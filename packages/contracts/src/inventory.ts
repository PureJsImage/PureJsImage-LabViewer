/** Only fields Lab can verify or needs to explain the local file choice. */
export interface InventoryPlane {
  readonly index: number
  readonly id?: string
  readonly width: number
  readonly height: number
  readonly sampleType: string
  readonly components: readonly { readonly kind: string; readonly unit?: string }[]
  readonly axes: readonly {
    readonly id: string
    readonly kind: string
    readonly length: number
    readonly unit?: string
    readonly calibration: readonly string[]
    readonly coordinates:
      | { readonly type: 'index' | 'labels' }
      | { readonly type: 'linear'; readonly origin: number; readonly step: number }
      | { readonly type: 'lookup'; readonly first: number; readonly last: number }
  }[]
}

export interface InventoryGroup {
  readonly primary: string
  readonly members: readonly {
    readonly path: string
    readonly role: string
    readonly byteLength: number
    readonly sha256?: string
  }[]
  readonly reader?: { readonly id: string; readonly version: string }
  readonly format: string
  readonly datasetCount: number
  readonly planes: readonly InventoryPlane[]
  /** Review-only groups cannot be opened via the inventory. */
  readonly reason?: string
}

export interface InventoryReview {
  readonly groups: readonly InventoryGroup[]
  readonly files: number
  readonly skipped: number
}
