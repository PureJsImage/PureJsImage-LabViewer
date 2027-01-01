import { type OpenedDatasetDescriptor, withoutPrintResolution } from '@pji-workbench/contracts'
import { PUREJSIMAGE_PACKAGE_VERSION } from '@pji-workbench/imaging'
import { enabledExampleScenarios } from '@pji-workbench/test-corpus'
import { Button, VisuallyHidden } from '@pji-workbench/ui'
import { useCallback, useEffect, useRef } from 'react'
import { fileKind, pixelSizeText } from '../../app/open-file.js'
import type { Measurements } from '../../app/useMeasurements.js'
import type { View } from '../../app/useView.js'
import type { ViewChanges } from '../../app/useViewChanges.js'
import type { ViewportRoi } from '../../ScientificViewport.js'
import { CitationPanel, OpenCitationButton } from '../citation/CitationPanel.js'
import { sha256Of } from '../citation/file-hash.js'
import {
  citationFileName,
  citationFileText,
  type LabBlock,
  labPixelSize,
} from '../citation/lab-block.js'
import { RegionCitationPart } from '../citation/RegionCitationPart.js'
import { planeText, regionText } from '../citation/region-text.js'
import { ShapeMark } from '../measure/marks.js'
import { PixelSizePart } from '../measure/PixelSizeEditor.js'
import { mainNumber, RegionDetails } from '../measure/RegionDetails.js'
import { copyText, regionsCsv, saveText } from '../measure/region-output.js'
import { pixelSize, regionLength, shapeFacts } from '../measure/region-shape.js'
import { countedPixels, noNumberText } from '../measure/region-values.js'
import type { WorkspaceHistoryControls } from '../project/useWorkspaceHistory.js'

/** Shows the cited plane. Nothing when it is on the screen already, or not in the open file. */
function useShowPlace(
  { target }: Measurements['openedCitation'],
  { component, selection }: View,
  { changeComponent, changeSelection, selectDataset }: ViewChanges,
): (() => void) | undefined {
  const show = useCallback((): void => {
    if (target === undefined || selection === undefined) return
    if (target.kind === 'dataset') {
      void selectDataset(target.datasetId)
      return
    }
    if (target.component !== component) changeComponent(target.component)
    changeSelection({
      displayAxes: target.displayAxes,
      fixedIndices: target.fixedIndices,
      resolutionLevel: selection.resolutionLevel,
    })
  }, [changeComponent, changeSelection, component, selectDataset, selection, target])
  return target === undefined ? undefined : show
}

/** The Measure tab without an image. A citation can be opened first, and says which file it needs. */
export function MeasureGuide({ controls }: { readonly controls: Measurements['openedCitation'] }) {
  return (
    <div className="measure inspector-content">
      <CitationPanel controls={controls} />
      <p>Open an image to measure it, or open a citation to check its number.</p>
      <div className="measure-buttons">
        <OpenCitationButton onOpen={(file) => void controls.open(file)} />
      </div>
    </div>
  )
}

/** The Measure tab: the regions of the plane, their numbers, their citations and the pixel size. */
export function MeasureTab({
  history,
  measurements,
  opened,
  view,
  viewChanges,
}: {
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly opened: OpenedDatasetDescriptor
  readonly view: View
  readonly viewChanges: ViewChanges
}) {
  const { applyProjectMutation, historyState } = history
  const workspace = historyState.snapshot
  const {
    citations,
    createRoi,
    deleteRoi,
    measuredRegions,
    openedCitation,
    planeRois,
    selectedOnPlane,
    selectedRegion,
    selectRoi,
    sizeForm,
    updateRoi,
    values,
  } = measurements
  const { activeCalibration, fullImage, selection, shownLevel, source } = view
  const { image, readingOf } = values
  const showPlace = useShowPlace(openedCitation, view, viewChanges)

  // The plane of a citation comes to the screen once. After that a person can look elsewhere.
  const shownFor = useRef<unknown>(undefined)
  const check =
    openedCitation.citation !== undefined && 'check' in openedCitation.citation
      ? openedCitation.citation.check
      : undefined
  useEffect(() => {
    if (check === undefined || !openedCitation.onScreen || shownFor.current === check) return
    if (showPlace === undefined) shownFor.current = check
    else showPlace()
  }, [check, openedCitation.onScreen, showPlace])

  const displayAxes = selection?.displayAxes ?? opened.selection.displayAxes
  const { axes } = (fullImage ?? opened).dataset
  const from = activeCalibration === undefined ? 'file' : 'person'
  const size = pixelSize(axes, displayAxes, from)
  // One axis alone gives no length, so half a size is no size.
  const sizeText = size && pixelSizeText(axes, displayAxes)
  const fileSize =
    activeCalibration === undefined
      ? size
      : pixelSize(withoutPrintResolution(opened.dataset).axes, displayAxes)
  const length = (id: string) => opened.dataset.axes.find((axis) => axis.id === id)?.length ?? 1
  const { components } = opened.dataset

  const selected = measuredRegions.find(({ id }) => id === selectedOnPlane?.id)
  const reading = selected && readingOf(selected)
  const main = selected && mainNumber(selected, reading, size, image?.unit)
  const change = (roi: ViewportRoi, next: Partial<Pick<ViewportRoi, 'name' | 'presentation'>>) => {
    const stored = planeRois.find(({ id }) => id === roi.id)
    if (stored !== undefined) void updateRoi({ ...stored, ...next })
  }

  // Which image of the file the numbers come from.
  const planes = [
    ...((source?.datasets.length ?? 0) > 1 ? [opened.dataset.name ?? opened.dataset.id] : []),
    ...(selection === undefined ? [] : planeText(opened.dataset.axes, selection)),
  ]
  const channel =
    components.length > 1 && image !== undefined
      ? (components[image.component]?.name ?? `channel ${image.component + 1}`)
      : undefined

  const textOf = async (region: ViewportRoi): Promise<string> => {
    const state = readingOf(region)
    const value = state?.state === 'ready' ? state.value : undefined
    const file = await citations.openFile()
    return regionText({
      geometry: region.geometry,
      facts: shapeFacts(region.geometry, size, value && countedPixels(value)),
      value,
      unit: image?.unit,
      pixelSize:
        sizeText && `${sizeText}, ${from === 'file' ? 'from the file' : 'set by a person'}`,
      plane: [...planes, ...(channel === undefined ? [] : [channel])],
      file:
        file === undefined || source === undefined
          ? undefined
          : {
              kind: fileKind(source),
              name: file.name,
              bytes: file.size,
              sha256: await sha256Of(file),
            },
      result: image?.result?.label,
      source: source?.source.name ?? 'the open image',
      version: PUREJSIMAGE_PACKAGE_VERSION,
    })
  }

  const save = (region: ViewportRoi): void => {
    const state = citations.citationOf(region)
    if (state?.state !== 'checked' || source === undefined) return
    const { citation, file } = state.checked
    const credit = enabledExampleScenarios().find(({ source: example }) =>
      example.files.some(({ sha256 }) => sha256 === file.sha256),
    )?.license.attribution
    const name = region.name ?? region.id
    const lab: LabBlock = {
      kind: fileKind(source) === 'Picture file' ? 'Picture file' : 'Data file',
      region: name,
      ...(size === undefined ? {} : { pixelSize: labPixelSize(size, from) }),
      ...(credit === undefined ? {} : { credit }),
    }
    saveText(citationFileName(file.name, name), citationFileText(citation, lab), 'application/json')
  }

  const saveNumbers = (): void => {
    const rows = measuredRegions.map((region) => {
      const state = readingOf(region)
      return { region, value: state?.state === 'ready' ? state.value : undefined }
    })
    const stem = (source?.source.name ?? 'image').replace(/\.[^.]+$/u, '')
    const text = regionsCsv(rows, {
      file: source?.source.name ?? '',
      plane: planes.join(', '),
      channel,
      unit: image?.unit,
      size,
    })
    saveText(`${stem}-regions.csv`, text, 'text/csv')
  }

  return (
    <div className="measure inspector-content" data-testid="roi-inspector">
      <CitationPanel controls={openedCitation} onShowPlace={showPlace} />
      {selectedRegion &&
      !selectedOnPlane &&
      selection &&
      selectedRegion.coordinateSpace === 'pixel' &&
      selectedRegion.axisIds.every((id, i) => selection.displayAxes[i] === id) ? (
        <div className="measure-state">
          <p>{selectedRegion.name ?? 'The selected region'} belongs to another plane.</p>
          <Button onClick={() => void createRoi(selectedRegion.geometry, selectedRegion.name)}>
            Copy region to this plane
          </Button>
        </div>
      ) : null}
      {planeRois.length === 0 ? (
        <p>Draw a rectangle to read its mean, minimum and maximum. Use Point to read one pixel.</p>
      ) : (
        <ul aria-label="Regions of interest" className="measure-list">
          {planeRois.map((roi) => {
            const region = measuredRegions.find(({ id }) => id === roi.id)
            const state = region && readingOf(region)
            const number =
              region === undefined
                ? 'not in this image'
                : (mainNumber(region, state, size, image?.unit)?.value ??
                  (state?.state === 'reading' ? 'Measuring…' : 'no number'))
            return (
              <li data-selected={roi.id === selectedOnPlane?.id} key={roi.id}>
                <button
                  aria-keyshortcuts="Delete"
                  aria-pressed={roi.id === selectedOnPlane?.id}
                  className="measure-row"
                  onClick={() => selectRoi(roi.id)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Delete' && event.key !== 'Backspace') return
                    event.preventDefault()
                    deleteRoi(roi.id)
                  }}
                  type="button"
                >
                  <ShapeMark kind={roi.geometry.kind} />
                  <span>{roi.name ?? roi.id}</span>
                  <span>{number}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <VisuallyHidden>
        <span aria-live="polite" data-testid="region-number">
          {main !== undefined
            ? `${main.label} ${main.value}`
            : reading?.state === 'ready'
              ? noNumberText(reading.value)
              : ''}
        </span>
      </VisuallyHidden>
      {selected === undefined ? null : (
        <RegionDetails
          channel={
            components.length > 1 && image !== undefined
              ? (components[image.component]?.name ?? String(image.component + 1))
              : undefined
          }
          image={image}
          key={selected.id}
          onCancel={() => values.cancel(selected)}
          onDelete={() => deleteRoi(selected.id)}
          onGeometry={(geometry) => void updateRoi({ ...selected, geometry })}
          onMeasure={() => values.measure(selected)}
          onRename={(name) => change(selected, { name: name.trim() || selected.id })}
          onVisible={(visible) =>
            change(selected, {
              presentation: {
                ...selected.presentation,
                style: { ...selected.presentation?.style, visible },
              },
            })
          }
          plane={{ width: length(displayAxes[0]), height: length(displayAxes[1]) }}
          reading={reading}
          region={selected}
          size={size}
        >
          <RegionCitationPart
            citation={citations.citationOf(selected)}
            obstacle={citations.obstacle(selected)}
            onCancel={() => citations.cancel(selected)}
            onCite={() => void citations.cite(selected)}
            onCopyText={() => copyText(() => textOf(selected))}
            onSave={() => save(selected)}
          />
        </RegionDetails>
      )}
      <PixelSizePart
        calibration={activeCalibration}
        displayAxes={displayAxes}
        fileSize={fileSize}
        isOpen={sizeForm.isOpen}
        linePixels={
          selected?.geometry.kind === 'line-segment' ? regionLength(selected.geometry) : undefined
        }
        onChange={(next) => {
          const datasetReferenceId = workspace.active?.datasetReferenceId
          if (datasetReferenceId === undefined) return
          applyProjectMutation(
            next === undefined
              ? { kind: 'calibration.remove', datasetReferenceId }
              : { kind: 'calibration.set', calibration: { ...next, datasetReferenceId } },
          )
        }}
        onOpen={sizeForm.setOpen}
        opened={opened}
        shownLevel={shownLevel?.level}
        size={size}
        sizeText={sizeText}
      />
      <div className="measure-buttons">
        {measuredRegions.length === 0 ? null : (
          <Button
            disabled={measuredRegions.some((region) => readingOf(region)?.state === 'reading')}
            onClick={saveNumbers}
          >
            Save numbers as CSV
          </Button>
        )}
        <OpenCitationButton onOpen={(file) => void openedCitation.open(file)} />
      </div>
    </div>
  )
}
