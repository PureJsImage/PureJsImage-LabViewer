import type { RpcJsonObject } from './analysis.js'
import type { DatasetHandleId, LocalFileAttachment, SeriesPreview } from './index.js'

/** Explicit local EDS workflow. The image must already be open in this Worker. */
export interface RegisteredMeasurementRequest {
  readonly datasetHandleId: DatasetHandleId
  readonly generation: number
  readonly operation: 'plan' | 'measure'
  readonly files: readonly LocalFileAttachment[]
  readonly roi?: RpcJsonObject
}

export interface RegisteredPixel {
  readonly index: number
  readonly u: number
  readonly v: number
  readonly x: number
  readonly y: number
}

export interface RegisteredGrid {
  readonly width: number
  readonly height: number
  readonly x: string
  readonly y: string
}

export interface RegisteredOverview {
  readonly model: string
  readonly matrix: readonly number[]
  readonly fitRms: number | null
  readonly checkpointRms: number | null
  readonly image: RegisteredGrid
  readonly detector: RegisteredGrid
  readonly pair: string
  readonly clipped: boolean
  readonly selected: number
  readonly calls: number
  readonly identityBytes: number
  readonly patchCount: number
  readonly points: readonly { readonly x: number; readonly y: number }[]
  readonly imagePoints: readonly { readonly x: number; readonly y: number }[]
  readonly energy: string
  readonly bins: number
  readonly region: string
  readonly windows: readonly {
    readonly name: string
    readonly from: number
    readonly to: number
    readonly unit: string
  }[]
}

export interface RegisteredCounts {
  readonly pixels: readonly RegisteredPixel[]
  readonly sums: readonly number[]
  readonly spectrum: SeriesPreview
  readonly total: number
  readonly checkedOriginals: boolean
  readonly stitch: {
    readonly width: number
    readonly height: number
    readonly positive: readonly number[]
    readonly transform: readonly number[]
  } | null
}

export type RegisteredMeasurementResponse =
  | { readonly kind: 'plan'; readonly plan: RegisteredOverview }
  | {
      readonly kind: 'measured'
      readonly plan: RegisteredOverview
      readonly counts: RegisteredCounts
      readonly zip: Uint8Array<ArrayBuffer>
    }
