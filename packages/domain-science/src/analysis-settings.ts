import { type AxisDescriptor, isRecord } from '@pji-workbench/contracts'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import {
  ANALYSIS_OPERATIONS,
  type ParticleAnalysisGraphOptions,
  THRESHOLD_MODES,
  type ThresholdComparison,
} from './analysis-workflows.js'

type AnalysisGraph = WorkspaceSnapshot['analysis']['graph']

/** Each question that the Analysis tab answers. */
export type AnalysisTaskId =
  | 'values'
  | 'particles'
  | 'regions'
  | 'surface'
  | 'frequencies'
  | 'stack'
  | 'batch'
  | 'operations'
  | 'eds'

export const WHOLE_IMAGE = 'whole-plane'

export type ParticleOverlayView =
  | 'labels'
  | 'mask'
  | 'outline'
  | 'numbered'
  | 'centroids'
  | 'ellipses'

export interface ParticleWorkflowSettings
  extends Omit<ParticleAnalysisGraphOptions, 'selection' | 'component'> {
  readonly roiId?: string
  readonly component: number
  readonly overlayView: ParticleOverlayView
}

export const DEFAULT_PARTICLE_WORKFLOW: ParticleWorkflowSettings = Object.freeze({
  component: 0,
  thresholdMethod: 'otsu',
  polarity: 'light',
  lower: 128,
  upper: 255,
  histogramBins: 256,
  windowRadius: 15,
  sauvolaK: 0.2,
  dynamicRange: 128,
  minimumCoefficientOfVariation: 0,
  noDataPolicy: 'background',
  backgroundRadius: 0,
  openRadius: 1,
  closeRadius: 0,
  fillHoles: true,
  clearBorder: false,
  minimumObjectPixels: 64,
  watershed: false,
  minimumPeakDistance: 3,
  minimumPeakHeight: 0,
  connectivity: 8,
  edgePolicy: 'exclude',
  minimumArea: 0,
  maximumArea: 1_000_000_000,
  minimumCircularity: 0,
  maximumCircularity: 1,
  minimumAspectRatio: 1,
  maximumAspectRatio: 1_000_000,
  minimumSolidity: 0,
  maximumSolidity: 1,
  overlayView: 'labels',
})

export interface ThresholdSettings {
  readonly threshold: number
  readonly mode: ThresholdComparison
  readonly connectivity: 4 | 8
}

export interface FftWorkspaceSettings {
  readonly roiId: string
  readonly spectrumDisplay: 'raw' | 'log1p'
  readonly radialBins: number
  readonly azimuthalBins: number
  readonly peakThreshold: number
  readonly minimumPeakDistance: number
  readonly maximumPeaks: number
  readonly maskKind: 'none' | 'bandpass' | 'notch'
  readonly minimumRadius: number
  readonly maximumRadius: number
  readonly notchX: number
  readonly notchY: number
  readonly notchRadius: number
}

export const DEFAULT_FFT_WORKSPACE: FftWorkspaceSettings = {
  roiId: WHOLE_IMAGE,
  spectrumDisplay: 'log1p',
  radialBins: 128,
  azimuthalBins: 180,
  peakThreshold: 0,
  minimumPeakDistance: 4,
  maximumPeaks: 32,
  maskKind: 'none',
  minimumRadius: 0,
  maximumRadius: 0.5,
  notchX: 0.1,
  notchY: 0,
  notchRadius: 0.02,
}

export interface StackWorkspaceSettings {
  readonly stackAxis: string
  readonly startIndex: number
  readonly endIndex: number
  readonly mode: 'min' | 'max' | 'mean' | 'sum' | 'montage' | 'statistics' | 'align'
  readonly columns: number
  readonly referenceIndex: number
  readonly maximumShift: number
  readonly minimumPeakRatio: number
  readonly edgePolicy: 'pad' | 'crop-overlap'
  readonly fillValue: number
}

/** All planes of one axis. */
export function defaultStack(axis: AxisDescriptor | undefined): StackWorkspaceSettings {
  return {
    stackAxis: axis?.id ?? '',
    startIndex: 0,
    endIndex: Math.max(0, (axis?.length ?? 1) - 1),
    mode: 'mean',
    columns: 4,
    referenceIndex: 0,
    maximumShift: 16,
    minimumPeakRatio: 1.2,
    edgePolicy: 'crop-overlap',
    fillValue: 0,
  }
}

export interface SurfaceWorkspaceSettings {
  readonly roiId: string
  readonly correction: 'none' | 'subtract-mean' | 'first-order-plane' | 'row-median' | 'polynomial'
  readonly polynomialDegree: 0 | 1 | 2
  readonly histogramBins: number
  readonly profileX0: number
  readonly profileY0: number
  readonly profileX1: number
  readonly profileY1: number
  readonly profileSamples: number
  readonly grainMethod: 'manual' | 'otsu' | 'triangle' | 'yen' | 'li' | 'mean'
  readonly grainPolarity: 'light' | 'dark'
  readonly grainLower: number
  readonly grainUpper: number
}

export const DEFAULT_SURFACE_WORKSPACE: SurfaceWorkspaceSettings = {
  roiId: WHOLE_IMAGE,
  correction: 'first-order-plane',
  polynomialDegree: 1,
  histogramBins: 128,
  profileX0: 0,
  profileY0: 0,
  profileX1: 255,
  profileY1: 255,
  profileSamples: 256,
  grainMethod: 'otsu',
  grainPolarity: 'light',
  grainLower: 0,
  grainUpper: 1,
}

/** The height profile runs along the diagonal of the measured area. */
export function surfaceProfileEndpoints(
  width: number,
  height: number,
  roi?: Readonly<{ x: number; y: number; width: number; height: number }>,
): Pick<SurfaceWorkspaceSettings, 'profileX0' | 'profileY0' | 'profileX1' | 'profileY1'> {
  if (roi !== undefined) {
    return {
      profileX0: roi.x,
      profileY0: roi.y,
      profileX1: roi.x + Math.max(0, roi.width - 1),
      profileY1: roi.y + Math.max(0, roi.height - 1),
    }
  }
  return {
    profileX0: 0,
    profileY0: 0,
    profileX1: Math.max(0, width - 1),
    profileY1: Math.max(0, height - 1),
  }
}

/** A result and the settings that made it, so that a person can go back to them. */
export type ResultSettings =
  | Readonly<{ task: 'particles'; settings: ParticleWorkflowSettings }>
  | Readonly<{ task: 'regions'; settings: ThresholdSettings }>
  | Readonly<{ task: 'surface'; settings: SurfaceWorkspaceSettings }>
  | Readonly<{ task: 'frequencies'; settings: FftWorkspaceSettings }>
  | Readonly<{ task: 'stack'; settings: StackWorkspaceSettings }>
  | Readonly<{ task: 'values' | 'operations' }>

const MEASUREMENTS: readonly string[] = [
  ANALYSIS_OPERATIONS.histogram,
  ANALYSIS_OPERATIONS.lineProfile,
  ANALYSIS_OPERATIONS.statistics,
]

/** What steps say about themselves. Results of an example or a saved project have no more. */
export function settingsOfGraph(graph: AnalysisGraph): ResultSettings | undefined {
  const last = graph.nodes.at(-1)
  if (last === undefined) return undefined
  if (MEASUREMENTS.includes(last.operation.id)) return { task: 'values' }
  const ids = graph.nodes.map(({ operation }) => operation.id)
  const own = new Set<string>(Object.values(ANALYSIS_OPERATIONS))
  const threshold = graph.nodes.find(
    ({ operation }) => operation.id === ANALYSIS_OPERATIONS.threshold,
  )?.parameters
  if (!ids.every((id) => own.has(id)) || !isRecord(threshold)) return undefined
  const connectivity = graph.nodes.find(
    ({ operation }) => operation.id === ANALYSIS_OPERATIONS.connectedComponents,
  )?.parameters
  const value = threshold['threshold']
  const mode = THRESHOLD_COMPARISONS.find(
    ([name]) => THRESHOLD_MODES[name] === threshold['mode'],
  )?.[0]
  if (typeof value !== 'number' || mode === undefined) return undefined
  return {
    task: 'regions',
    settings: {
      threshold: value,
      mode,
      connectivity: isRecord(connectivity) && connectivity['connectivity'] === 4 ? 4 : 8,
    },
  }
}

export const THRESHOLD_COMPARISONS = [
  ['greater-than', 'Greater than'],
  ['greater-than-or-equal', 'Greater than or equal'],
  ['less-than', 'Less than'],
  ['less-than-or-equal', 'Less than or equal'],
] as const satisfies readonly (readonly [ThresholdComparison, string])[]

/** How a threshold is found. The names in brackets are the names of the methods. */
export const THRESHOLD_METHODS = [
  ['otsu', 'Automatic (Otsu)'],
  ['triangle', 'Automatic (triangle)'],
  ['yen', 'Automatic (Yen)'],
  ['li', 'Automatic (Li)'],
  ['mean', 'Mean value'],
  ['sauvola', 'Local (Sauvola)'],
  ['manual', 'My own values'],
] as const satisfies readonly (readonly [ParticleWorkflowSettings['thresholdMethod'], string])[]

/** The choices of a height map. */
export const SURFACE_LEVELING = [
  ['first-order-plane', 'Plane (tilt)'],
  ['subtract-mean', 'Mean height'],
  ['row-median', 'Median of each row'],
  ['polynomial', 'Polynomial'],
  ['none', 'Nothing'],
] as const satisfies readonly (readonly [SurfaceWorkspaceSettings['correction'], string])[]

export const STACK_MODES = [
  ['mean', 'Mean'],
  ['max', 'Maximum'],
  ['min', 'Minimum'],
  ['sum', 'Sum'],
  ['montage', 'Side by side'],
  ['statistics', 'Numbers per plane'],
  ['align', 'Align shifted planes'],
] as const satisfies readonly (readonly [StackWorkspaceSettings['mode'], string])[]

const nameOf = (options: readonly (readonly [string, string])[], value: string): string =>
  options.find(([id]) => id === value)?.[1] ?? value

/** The settings behind a result in a few words. The steps hold all of them. */
export function settingsText(from: ResultSettings): string {
  switch (from.task) {
    case 'particles': {
      const { minimumObjectPixels, polarity, thresholdMethod, watershed } = from.settings
      return [
        polarity === 'light' ? 'Bright' : 'Dark',
        nameOf(THRESHOLD_METHODS, thresholdMethod),
        `at least ${minimumObjectPixels} px`,
        ...(watershed ? ['touching ones separated'] : []),
      ].join(', ')
    }
    case 'surface':
      return `${nameOf(SURFACE_LEVELING, from.settings.correction)} subtracted`
    case 'frequencies':
      return from.settings.spectrumDisplay === 'log1p' ? 'Log scale' : 'Linear scale'
    case 'stack': {
      const { endIndex, mode, startIndex } = from.settings
      return `${nameOf(STACK_MODES, mode)}, planes ${startIndex + 1} to ${endIndex + 1}`
    }
    // Connected regions say their threshold in a sentence of their own.
    case 'regions':
    case 'values':
    case 'operations':
      return ''
  }
}
