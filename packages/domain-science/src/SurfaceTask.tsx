import {
  AmountField,
  ChoiceField,
  changedCount,
  type Estimate,
  MoreSettings,
  RegionField,
  RunTask,
  SettingsGroup,
} from './analysis-fields.js'
import {
  DEFAULT_SURFACE_WORKSPACE,
  SURFACE_LEVELING,
  type SurfaceWorkspaceSettings,
  surfaceProfileEndpoints,
  THRESHOLD_METHODS,
} from './analysis-settings.js'
import type { ViewportRoi } from './viewport-roi.js'

const GRAIN_METHODS = THRESHOLD_METHODS.flatMap(([method, name]) =>
  method === 'sauvola' ? [] : [[method, name] as const],
)
const RARE = [
  'histogramBins',
  'profileX0',
  'profileY0',
  'profileX1',
  'profileY1',
  'profileSamples',
  'grainMethod',
  'grainPolarity',
  'grainLower',
  'grainUpper',
] as const satisfies readonly (keyof SurfaceWorkspaceSettings)[]

/** The roughness of a height map, after its tilt is taken away. */
export function SurfaceTask({
  busy,
  estimate,
  message,
  onCancel,
  onChange,
  onRun,
  plane,
  regions,
  settings,
  unit,
}: {
  readonly busy: boolean
  readonly estimate: Estimate
  readonly message?: string | undefined
  readonly onCancel: () => void
  readonly onChange: (settings: SurfaceWorkspaceSettings) => void
  readonly onRun: () => void
  /** The size of the plane in pixels. */
  readonly plane: Readonly<{ width: number; height: number }>
  readonly regions: readonly ViewportRoi[]
  readonly settings: SurfaceWorkspaceSettings
  /** The unit of the heights. */
  readonly unit?: string | undefined
}) {
  const patch = (next: Partial<SurfaceWorkspaceSettings>): void =>
    onChange({ ...settings, ...next })
  const endpoints = (roiId: string) => {
    const geometry = regions.find(({ id }) => id === roiId)?.geometry
    return surfaceProfileEndpoints(
      plane.width,
      plane.height,
      geometry?.kind === 'rectangle' ? geometry : undefined,
    )
  }
  const usual = { ...DEFAULT_SURFACE_WORKSPACE, ...endpoints(settings.roiId) }
  const heightUnit = unit === undefined ? {} : { unit }
  return (
    <div className="task-form">
      <RegionField
        kinds={['rectangle', 'ellipse', 'polygon']}
        onChange={(roiId) => patch({ roiId, ...endpoints(roiId) })}
        regions={regions}
        value={settings.roiId}
      />
      <ChoiceField
        label="Subtract first"
        onChange={(correction) => patch({ correction })}
        options={SURFACE_LEVELING}
        value={settings.correction}
      />
      {settings.correction === 'polynomial' ? (
        <ChoiceField
          label="Degree"
          onChange={(degree) =>
            patch({ polynomialDegree: degree === '0' ? 0 : degree === '1' ? 1 : 2 })
          }
          options={[
            ['0', '0, mean'],
            ['1', '1, plane'],
            ['2', '2, bowl'],
          ]}
          value={
            settings.polynomialDegree === 0 ? '0' : settings.polynomialDegree === 1 ? '1' : '2'
          }
        />
      ) : null}
      <MoreSettings
        changed={changedCount(settings, usual, RARE)}
        onReset={() => patch(Object.fromEntries(RARE.map((name) => [name, usual[name]])))}
      >
        <SettingsGroup title="Height plots">
          <AmountField
            label="Histogram bars"
            maximum={4096}
            minimum={2}
            onChange={(histogramBins) => patch({ histogramBins })}
            step={1}
            value={settings.histogramBins}
          />
          <AmountField
            label="Profile from x"
            minimum={0}
            onChange={(profileX0) => patch({ profileX0 })}
            unit="px"
            value={settings.profileX0}
          />
          <AmountField
            label="Profile from y"
            minimum={0}
            onChange={(profileY0) => patch({ profileY0 })}
            unit="px"
            value={settings.profileY0}
          />
          <AmountField
            label="Profile to x"
            minimum={0}
            onChange={(profileX1) => patch({ profileX1 })}
            unit="px"
            value={settings.profileX1}
          />
          <AmountField
            label="Profile to y"
            minimum={0}
            onChange={(profileY1) => patch({ profileY1 })}
            unit="px"
            value={settings.profileY1}
          />
          <AmountField
            label="Points of the profile"
            maximum={65536}
            minimum={2}
            onChange={(profileSamples) => patch({ profileSamples })}
            step={1}
            value={settings.profileSamples}
          />
        </SettingsGroup>
        <SettingsGroup title="Grains">
          <ChoiceField
            label="Grains are"
            onChange={(grainPolarity) => patch({ grainPolarity })}
            options={[
              ['light', 'High'],
              ['dark', 'Low'],
            ]}
            value={settings.grainPolarity}
          />
          <ChoiceField
            label="Threshold"
            onChange={(grainMethod) => patch({ grainMethod })}
            options={GRAIN_METHODS}
            value={settings.grainMethod}
          />
          {settings.grainMethod === 'manual' ? (
            <>
              <AmountField
                label="From height"
                onChange={(grainLower) => patch({ grainLower })}
                value={settings.grainLower}
                {...heightUnit}
              />
              <AmountField
                label="To height"
                onChange={(grainUpper) => patch({ grainUpper })}
                value={settings.grainUpper}
                {...heightUnit}
              />
            </>
          ) : null}
        </SettingsGroup>
      </MoreSettings>
      <RunTask
        busy={busy}
        estimate={estimate}
        label="Measure roughness"
        message={message}
        onCancel={onCancel}
        onRun={onRun}
      />
      <dl className="task-terms">
        <div>
          <dt>Ra</dt>
          <dd>mean distance from the mean height</dd>
        </div>
        <div>
          <dt>Rq</dt>
          <dd>root mean square of that distance</dd>
        </div>
        <div>
          <dt>Rz</dt>
          <dd>highest minus lowest height of the area</dd>
        </div>
      </dl>
    </div>
  )
}
