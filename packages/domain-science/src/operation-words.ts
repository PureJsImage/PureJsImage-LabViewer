import { resultWord } from './result-words.js'

// Operations have titles for programs, such as "Reference threshold methods". The screen says what
// each one does. The titles in saved projects stay as they are.

const TITLES: Readonly<Record<string, string>> = {
  'pji-workbench.materials.filter.background-subtract': 'Even out the background',
  'pji-workbench.materials.filter.box': 'Mean filter',
  'pji-workbench.materials.filter.convolution': 'Filter with your own kernel',
  'pji-workbench.materials.filter.gradient': 'Edges (Sobel, Scharr)',
  'pji-workbench.materials.filter.laplacian': 'Edges (Laplacian)',
  'pji-workbench.materials.filter.maximum': 'Maximum filter',
  'pji-workbench.materials.filter.median': 'Median filter',
  'pji-workbench.materials.filter.minimum': 'Minimum filter',
  'pji-workbench.materials.filter.multiscale-contrast': 'Contrast of small and large things',
  'pji-workbench.materials.filter.outlier': 'Remove single bad pixels',
  'pji-workbench.materials.filter.unsharp-mask': 'Sharpen (unsharp mask)',
  'pji-workbench.materials.frequency.fft-2d': 'Spatial frequencies (FFT)',
  'pji-workbench.materials.geometry.flip': 'Flip',
  'pji-workbench.materials.geometry.rotate-right-angle': 'Rotate by 90°, 180° or 270°',
  'pji-workbench.materials.geometry.translate': 'Move',
  'pji-workbench.materials.numeric.add-constant': 'Add a number',
  'pji-workbench.materials.numeric.clamp': 'Limit the values',
  'pji-workbench.materials.numeric.convert': 'Change the sample type',
  'pji-workbench.materials.numeric.divide-constant': 'Divide by a number',
  'pji-workbench.materials.numeric.gamma': 'Gamma',
  'pji-workbench.materials.numeric.image-calculator': 'Calculate with two images',
  'pji-workbench.materials.numeric.invert': 'Invert the values',
  'pji-workbench.materials.numeric.log': 'Logarithm',
  'pji-workbench.materials.numeric.multiply-constant': 'Multiply by a number',
  'pji-workbench.materials.numeric.normalize': 'Scale the values to a range',
  'pji-workbench.materials.numeric.square-root': 'Square root',
  'pji-workbench.materials.numeric.subtract-constant': 'Subtract a number',
  'pji-workbench.materials.particles.analyze': 'Filter and measure particles',
  'pji-workbench.materials.segmentation.binary-clear-border': 'Remove objects at the border',
  'pji-workbench.materials.segmentation.binary-close': 'Close gaps',
  'pji-workbench.materials.segmentation.binary-dilate': 'Grow objects',
  'pji-workbench.materials.segmentation.binary-erode': 'Shrink objects',
  'pji-workbench.materials.segmentation.binary-fill-holes': 'Fill holes',
  'pji-workbench.materials.segmentation.binary-open': 'Remove specks',
  'pji-workbench.materials.segmentation.binary-outline': 'Outline objects',
  'pji-workbench.materials.segmentation.binary-remove-small': 'Remove small objects',
  'pji-workbench.materials.segmentation.euclidean-distance-transform': 'Distance to the background',
  'pji-workbench.materials.segmentation.threshold-reference': 'Threshold',
  'pji-workbench.materials.segmentation.watershed': 'Separate touching particles',
  'pji-workbench.materials.stack.montage': 'Planes side by side',
  'pji-workbench.materials.stack.phase-correlation-align': 'Align shifted planes',
  'pji-workbench.materials.stack.statistics': 'Numbers per plane',
  'pji-workbench.materials.stack.sum-projection': 'Sum of planes',
  'pji-workbench.materials.surface.analyze': 'Measure roughness',
  'pji-workbench.materials.surface.correct': 'Level the surface',
  'purejsimage.analysis.connected-components': 'Find connected regions',
  'purejsimage.analysis.crop': 'Crop',
  'purejsimage.analysis.gaussian-blur': 'Gaussian blur',
  'purejsimage.analysis.histogram': 'Histogram of a region',
  'purejsimage.analysis.line-profile': 'Line profile',
  'purejsimage.analysis.projection': 'Combine planes',
  'purejsimage.analysis.resample': 'Resample',
  'purejsimage.analysis.select-resolution-level': 'Choose a smaller level',
  'purejsimage.analysis.slice': 'Cut out planes',
  'purejsimage.analysis.statistics': 'Numbers of a region',
  'purejsimage.analysis.threshold': 'Threshold',
}

/** Operations on a region have a form of their own in the Analysis tab. */
const FORMS: Readonly<Record<string, string>> = {
  'pji-workbench.materials.frequency.fft-2d': 'Spatial frequencies (FFT)',
  'pji-workbench.materials.particles.analyze': 'Count particles',
  'pji-workbench.materials.segmentation.threshold-reference': 'Find areas past a threshold',
  'pji-workbench.materials.surface.analyze': 'Surface roughness',
  'pji-workbench.materials.surface.correct': 'Surface roughness',
  'purejsimage.analysis.histogram': 'Values of a region',
  'purejsimage.analysis.line-profile': 'Values of a region',
}

/** Where an operation is that the list cannot run, because it works on a region. */
export function operationPlace(id: string): string {
  const form = FORMS[id]
  return form === undefined
    ? 'Draw a region. Its numbers are in the Measure tab.'
    : `This has a form of its own in the list above: “${form}”.`
}

const CATEGORIES: Readonly<Record<string, string>> = {
  'scientific-analysis': 'Basics',
  arithmetic: 'Values',
  geometry: 'Shape of the image',
  numeric: 'Values',
}

const VALUES: Readonly<Record<string, string>> = {
  'crop-overlap': 'cut off',
  li: 'Li',
  otsu: 'Otsu',
  sauvola: 'Sauvola',
  yen: 'Yen',
  'first-order-plane': 'plane (tilt)',
  'greater-or-equal': 'greater than or equal',
  'less-or-equal': 'less than or equal',
  log1p: 'log scale',
  'row-median': 'median of each row',
  'subtract-mean': 'mean height',
  dark: 'dark',
  light: 'bright',
  raw: 'linear scale',
}

const PARAMETERS: Readonly<Record<string, string>> = {
  connectivity: 'Neighbors of a pixel',
  dynamicRange: 'Range of values R',
  grainPolarity: 'Grains are',
  method: 'Method',
  minimumCoefficientOfVariation: 'Smallest variation',
  mode: 'Comparison',
  noDataPolicy: 'Missing samples are',
  polarity: 'Particles are',
  sauvolaK: 'Sensitivity k',
}

/** What an operation does, in a few words. */
export function operationTitle(id: string, title = id): string {
  return TITLES[id] ?? title
}

export function operationCategory(category: string): string {
  return CATEGORIES[category] ?? resultWord(category)
}

/** A choice such as "crop-overlap" in words. */
export function parameterValue(value: unknown): string {
  if (value === true) return 'yes'
  if (value === false) return 'no'
  if (typeof value === 'string') return VALUES[value] ?? value.replaceAll('-', ' ')
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(parameterValue).join(', ')
  return JSON.stringify(value)
}

/** The plane and the pixels that a step reads. The region and the view say them better. */
const PLACES = new Set(['displayAxes', 'fixedIndices', 'roiX', 'roiY', 'roiWidth', 'roiHeight'])

/** The settings of a step, such as "Threshold 128" and "Comparison greater than". */
export function parameterRows(
  parameters: unknown,
): readonly Readonly<{ name: string; label: string; value: string }>[] {
  if (typeof parameters !== 'object' || parameters === null) return []
  return Object.entries(parameters).flatMap(([name, value]) =>
    PLACES.has(name) || (name === 'component' && value === 0)
      ? []
      : name === 'component' && typeof value === 'number'
        ? [{ name, label: 'Channel', value: String(value + 1) }]
        : [{ name, label: PARAMETERS[name] ?? resultWord(name), value: parameterValue(value) }],
  )
}
