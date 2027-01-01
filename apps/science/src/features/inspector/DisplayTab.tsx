import type {
  DisplayMapping,
  OpenedDatasetDescriptor,
  PlaneSelection,
} from '@pji-workbench/contracts'
import type { PlaneSample } from '../../display-range.js'
import { axisName } from '../source/axis-words.js'
import { axisPairOptions } from '../source/source-model.js'
import { contrastText, ValueHistogram } from './ValueHistogram.js'

/** Channel, plane axes, level and contrast. Nothing here changes a source pixel. */
export function DisplayTab({
  channels,
  component,
  mapping,
  onComponent,
  onMapping,
  onSelection,
  opened,
  sample,
  selection,
  unit,
}: {
  /** Their names. Empty when there is only one. */
  readonly channels: readonly string[]
  readonly component: number
  readonly mapping: DisplayMapping
  readonly onComponent: (component: number) => void
  readonly onMapping: (mapping: DisplayMapping) => void
  readonly onSelection: (selection: PlaneSelection) => void
  readonly opened: OpenedDatasetDescriptor
  /** The values of the plane that decide the automatic contrast. */
  readonly sample: PlaneSample | undefined
  readonly selection: PlaneSelection
  /** The unit of the values on the screen. */
  readonly unit: string | undefined
}) {
  const nameOf = (axisId: string) =>
    axisName(opened.dataset.axes.find(({ id }) => id === axisId) ?? { id: axisId })
  const pairs = axisPairOptions(opened, selection.displayAxes)
  return (
    <div className="inspector-content form-stack">
      {mapping.omeZarrChannels === undefined ? (
        <ValueHistogram range={mapping} sample={sample} unit={unit} />
      ) : null}
      <label>
        Display range
        <select
          value={mapping.range}
          onChange={(event) =>
            onMapping(
              event.target.value === 'auto'
                ? { ...mapping, mode: 'linear', range: 'auto' }
                : {
                    ...mapping,
                    mode: 'linear',
                    range: 'manual',
                    minimum: mapping.minimum ?? 0,
                    maximum: mapping.maximum ?? 255,
                  },
            )
          }
        >
          <option value="auto">Automatic</option>
          <option value="manual">Manual</option>
        </select>
      </label>
      {mapping.range === 'manual' ? (
        <div className="display-range-inputs">
          <label>
            Minimum
            <input
              step="any"
              type="number"
              value={mapping.minimum ?? 0}
              onChange={(event) => onMapping({ ...mapping, minimum: Number(event.target.value) })}
            />
          </label>
          <label>
            Maximum
            <input
              step="any"
              type="number"
              value={mapping.maximum ?? 255}
              onChange={(event) => onMapping({ ...mapping, maximum: Number(event.target.value) })}
            />
          </label>
        </div>
      ) : null}
      {mapping.range === 'manual' && unit !== undefined ? (
        <p className="panel-note">Minimum and maximum are in {unit}.</p>
      ) : null}
      {mapping.range === 'auto' &&
      sample?.histogram !== undefined &&
      mapping.omeZarrChannels === undefined ? (
        <p className="panel-note">{contrastText(sample, unit)}</p>
      ) : null}
      <p className="panel-note">Contrast never changes the values of the image.</p>
      {channels.length > 0 ? (
        <label>
          Channel
          <select value={component} onChange={(event) => onComponent(Number(event.target.value))}>
            {channels.map((name, index) => (
              <option key={opened.dataset.components[index]?.id} value={index}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {pairs.length > 1 ? (
        <label>
          Plane axes
          <select
            value={selection.displayAxes.join('/')}
            onChange={(event) => {
              const pair = pairs.find((candidate) => candidate.join('/') === event.target.value)
              if (pair === undefined) return
              onSelection({
                ...selection,
                displayAxes: pair,
                fixedIndices: opened.dataset.axes
                  .filter(({ id }) => id !== pair[0] && id !== pair[1])
                  .map(({ id }) => ({ axisId: id, index: 0 })),
              })
            }}
          >
            {pairs.map((pair) => (
              <option key={pair.join('/')} value={pair.join('/')}>
                {pair.map(nameOf).join(' / ')}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {opened.dataset.capabilities.resolutionLevels && opened.dataset.levels.length > 1 ? (
        <label>
          Resolution level
          <select
            value={selection.resolutionLevel}
            onChange={(event) =>
              onSelection({ ...selection, resolutionLevel: Number(event.target.value) })
            }
          >
            {opened.dataset.levels.map(({ level }) => (
              <option key={level} value={level}>
                Level {level}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {selection.fixedIndices.map((fixed) => {
        const axis = opened.dataset.axes.find(({ id }) => id === fixed.axisId)
        if (axis === undefined) return null
        return (
          <label key={axis.id}>
            {axis.name ?? axis.id} index
            <input
              max={Math.max(0, axis.length - 1)}
              min={0}
              type="number"
              value={fixed.index}
              onChange={(event) =>
                onSelection({
                  ...selection,
                  fixedIndices: selection.fixedIndices.map((candidate) =>
                    candidate.axisId === axis.id
                      ? { axisId: axis.id, index: Number(event.target.value) }
                      : candidate,
                  ),
                })
              }
            />
          </label>
        )
      })}
      {mapping.omeZarrChannels === undefined ? null : (
        <fieldset className="form-stack">
          <legend>OME-Zarr channels</legend>
          <label>
            Color model
            <select
              value={mapping.colorModel ?? 'color'}
              onChange={(event) =>
                onMapping({
                  ...mapping,
                  colorModel: event.target.value === 'greyscale' ? 'greyscale' : 'color',
                })
              }
            >
              <option value="color">Color</option>
              <option value="greyscale">Greyscale</option>
            </select>
          </label>
          {mapping.omeZarrChannels.map((channel, index) => {
            const channels = mapping.omeZarrChannels
            if (channels === undefined) return null
            return (
              <fieldset className="form-stack" key={channel.index}>
                <legend>{channel.label ?? `Channel ${channel.index}`}</legend>
                <label>
                  <input
                    checked={channel.active}
                    onChange={(event) =>
                      onMapping({
                        ...mapping,
                        omeZarrChannels: channels.map((candidate, candidateIndex) =>
                          candidateIndex === index
                            ? { ...candidate, active: event.target.checked }
                            : candidate,
                        ),
                      })
                    }
                    type="checkbox"
                  />
                  Active
                </label>
                <label>
                  Color
                  <input
                    onChange={(event) => {
                      const hex = event.target.value.replace('#', '')
                      const color = Number.parseInt(hex, 16)
                      if (!Number.isFinite(color)) return
                      onMapping({
                        ...mapping,
                        omeZarrChannels: channels.map((candidate, candidateIndex) =>
                          candidateIndex === index ? { ...candidate, color } : candidate,
                        ),
                      })
                    }}
                    type="color"
                    value={`#${(channel.color ?? 0xffffff).toString(16).padStart(6, '0')}`}
                  />
                </label>
                <label>
                  Coefficient
                  <input
                    onChange={(event) =>
                      onMapping({
                        ...mapping,
                        omeZarrChannels: channels.map((candidate, candidateIndex) =>
                          candidateIndex === index
                            ? { ...candidate, coefficient: Number(event.target.value) }
                            : candidate,
                        ),
                      })
                    }
                    step="0.1"
                    type="number"
                    value={channel.coefficient ?? 1}
                  />
                </label>
                <label>
                  <input
                    checked={channel.inverted === true}
                    onChange={(event) =>
                      onMapping({
                        ...mapping,
                        omeZarrChannels: channels.map((candidate, candidateIndex) =>
                          candidateIndex === index
                            ? { ...candidate, inverted: event.target.checked }
                            : candidate,
                        ),
                      })
                    }
                    type="checkbox"
                  />
                  Invert
                </label>
                {channel.window === undefined ? null : (
                  <p className="panel-note">
                    Window in the file: {channel.window.start} to {channel.window.end}
                  </p>
                )}
              </fieldset>
            )
          })}
          <p className="panel-note">
            These settings change only the view. The file stays as it is.
          </p>
        </fieldset>
      )}
    </div>
  )
}
