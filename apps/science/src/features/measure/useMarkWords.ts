import { useCallback, useMemo } from 'react'
import type { View } from '../../app/useView.js'
import type { RegionSize, ViewportRoi } from '../../ScientificViewport.js'
import { inFullImage } from './image-level.js'
import { mainNumber } from './RegionDetails.js'
import { pixelSize, shapeFacts } from './region-shape.js'
import type { RegionValues } from './useRegionValues.js'

/** The words at the regions on the image: their numbers, and the size while one is drawn. */
export function useMarkWords(
  { fullImage, opened, selection, shownLevel }: View,
  regions: readonly ViewportRoi[],
  { image, readingOf }: RegionValues,
) {
  const axes = (fullImage ?? opened)?.dataset.axes
  const displayAxes = selection?.displayAxes
  const size = useMemo(
    () => axes && displayAxes && pixelSize(axes, displayAxes),
    [axes, displayAxes],
  )
  const unit = image?.unit
  const regionNotes = useMemo(
    () =>
      new Map(
        regions.flatMap((region) => {
          const main = mainNumber(region, readingOf(region), size, unit)
          if (main === undefined) return []
          // "5.487 nm" says that it is a length. "663.2" does not say that it is a mean.
          const note = main.label === 'Length' ? main.value : `${main.label} ${main.value}`
          return [[region.id, note] as const]
        }),
      ),
    [readingOf, regions, size, unit],
  )
  const sizeOnScreen = useCallback(
    (geometry: ViewportRoi['geometry']): RegionSize | undefined =>
      shapeFacts(inFullImage(geometry, shownLevel), size)[0],
    [shownLevel, size],
  )
  return { regionNotes, sizeOnScreen } as const
}
