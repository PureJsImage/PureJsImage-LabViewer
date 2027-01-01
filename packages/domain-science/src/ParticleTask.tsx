import { formatArea, formatLength } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import {
  AmountField,
  CheckField,
  ChoiceField,
  changedCount,
  type Estimate,
  MoreSettings,
  RegionField,
  RunTask,
  SettingsGroup,
} from './analysis-fields.js'
import {
  DEFAULT_PARTICLE_WORKFLOW,
  type ParticleOverlayView,
  type ParticleWorkflowSettings,
  THRESHOLD_METHODS,
  WHOLE_IMAGE,
} from './analysis-settings.js'
import type { ViewportRoi } from './viewport-roi.js'

/** The size of one pixel, when the image has the same unit along both sides. */
export interface PixelSize {
  readonly width: number
  readonly height: number
  readonly unit: string
}

/** The settings that are closed behind "More settings". */
const RARE = [
  'minimumCoefficientOfVariation',
  'noDataPolicy',
  'backgroundRadius',
  'openRadius',
  'closeRadius',
  'fillHoles',
  'clearBorder',
  'minimumPeakDistance',
  'minimumPeakHeight',
  'connectivity',
  'edgePolicy',
  'minimumArea',
  'maximumArea',
  'minimumCircularity',
  'maximumCircularity',
  'minimumAspectRatio',
  'maximumAspectRatio',
  'minimumSolidity',
  'maximumSolidity',
] as const satisfies readonly (keyof ParticleWorkflowSettings)[]

const OVERLAYS = [
  ['labels', 'Colors'],
  ['outline', 'Outlines'],
  ['numbered', 'Numbers'],
  ['mask', 'One color'],
  ['centroids', 'Centers'],
  ['ellipses', 'Ellipses'],
] as const satisfies readonly (readonly [ParticleOverlayView, string])[]

/** An object at the edge of the whole image is cut off. Inside a drawn region it still counts. */
function usualEdges(roiId: string | undefined): ParticleWorkflowSettings['edgePolicy'] {
  return roiId === undefined ? 'exclude' : 'include'
}

/** The form of the particle count: what to look for, what to ignore, and the one button. */
export function ParticleTask({
  busy,
  channels,
  estimate,
  message,
  onCancel,
  onClosePreview,
  onChange,
  onOpenScripts,
  onPreview,
  onRun,
  onSaveRecipe,
  pixel,
  regions,
  settings,
  steps,
}: {
  readonly busy: boolean
  /** The names of the components of a pixel. */
  readonly channels: readonly string[]
  readonly estimate: Estimate
  readonly message?: string | undefined
  readonly onCancel: () => void
  readonly onClosePreview?: (() => void) | undefined
  readonly onChange: (settings: ParticleWorkflowSettings) => void
  readonly onOpenScripts: () => void
  readonly onPreview: () => void
  readonly onRun: () => void
  readonly onSaveRecipe: () => void
  readonly pixel?: PixelSize | undefined
  readonly regions: readonly ViewportRoi[]
  readonly settings: ParticleWorkflowSettings
  readonly steps: readonly string[]
}) {
  const patch = (next: Partial<ParticleWorkflowSettings>): void =>
    onChange({ ...settings, ...next })
  const area = (pixels: number): string | undefined =>
    pixel === undefined || !Number.isFinite(pixels) || pixels <= 0 || pixels >= 1e9
      ? undefined
      : formatArea(pixels * pixel.width * pixel.height, pixel.unit)
  const length = (pixels: number): string | undefined =>
    pixel === undefined || !Number.isFinite(pixels) || pixels <= 0
      ? undefined
      : formatLength(pixels * pixel.width, pixel.unit)
  const usual = { ...DEFAULT_PARTICLE_WORKFLOW, edgePolicy: usualEdges(settings.roiId) }
  const { thresholdMethod } = settings
  return (
    <div className="task-form">
      <RegionField
        kinds={['rectangle', 'ellipse', 'polygon']}
        onChange={(chosen) => {
          const { roiId: _before, ...rest } = settings
          const roiId = chosen === WHOLE_IMAGE ? undefined : chosen
          onChange({
            ...rest,
            ...(roiId === undefined ? {} : { roiId }),
            edgePolicy: usualEdges(roiId),
          })
        }}
        regions={regions}
        value={settings.roiId ?? WHOLE_IMAGE}
      />
      {channels.length < 2 ? null : (
        <ChoiceField
          label="Channel"
          onChange={(component) => patch({ component: Number(component) })}
          options={channels.map((name, index) => [String(index), name])}
          value={String(settings.component)}
        />
      )}
      <ChoiceField
        label="Particles are"
        onChange={(polarity) => patch({ polarity })}
        options={[
          ['light', 'Bright'],
          ['dark', 'Dark'],
        ]}
        value={settings.polarity}
      />
      <ChoiceField
        label="Threshold"
        onChange={(method) => patch({ thresholdMethod: method })}
        options={THRESHOLD_METHODS}
        value={thresholdMethod}
      />
      {thresholdMethod === 'manual' ? (
        <>
          <AmountField
            label="From value"
            onChange={(lower) => patch({ lower })}
            value={settings.lower}
          />
          <AmountField
            label="To value"
            onChange={(upper) => patch({ upper })}
            value={settings.upper}
          />
        </>
      ) : null}
      {thresholdMethod === 'sauvola' ? (
        <>
          <AmountField
            label="Window radius"
            maximum={128}
            minimum={1}
            note={length(settings.windowRadius)}
            onChange={(windowRadius) => patch({ windowRadius })}
            step={1}
            unit="px"
            value={settings.windowRadius}
          />
          <AmountField
            label="Sensitivity k"
            maximum={1}
            minimum={-1}
            onChange={(sauvolaK) => patch({ sauvolaK })}
            step={0.01}
            value={settings.sauvolaK}
          />
          <AmountField
            label="Range of values R"
            minimum={0.000001}
            onChange={(dynamicRange) => patch({ dynamicRange })}
            value={settings.dynamicRange}
          />
        </>
      ) : null}
      <AmountField
        label="Ignore smaller than"
        minimum={0}
        note={area(settings.minimumObjectPixels)}
        onChange={(minimumObjectPixels) => patch({ minimumObjectPixels })}
        step={1}
        unit="px"
        value={settings.minimumObjectPixels}
      />
      <CheckField
        checked={settings.watershed}
        label="Separate touching particles"
        onChange={(watershed) => patch({ watershed })}
      />
      <MoreSettings
        changed={changedCount(settings, usual, RARE)}
        onReset={() => patch(Object.fromEntries(RARE.map((name) => [name, usual[name]])))}
      >
        <SettingsGroup title="Before the threshold">
          <AmountField
            label="Even out background, radius"
            maximum={64}
            minimum={0}
            note={length(settings.backgroundRadius) ?? '0 is off'}
            onChange={(backgroundRadius) => patch({ backgroundRadius })}
            step={1}
            unit="px"
            value={settings.backgroundRadius}
          />
          <ChoiceField
            label="Missing samples are"
            onChange={(noDataPolicy) => patch({ noDataPolicy })}
            options={[
              ['background', 'Background'],
              ['foreground', 'Particle'],
              ['propagate', 'Left out'],
            ]}
            value={settings.noDataPolicy}
          />
          <AmountField
            label="Smallest variation"
            maximum={10}
            minimum={0}
            note={
              settings.minimumCoefficientOfVariation === 0
                ? '0 is off'
                : 'Standard deviation divided by mean. A flatter image has no particles.'
            }
            onChange={(minimumCoefficientOfVariation) => patch({ minimumCoefficientOfVariation })}
            step={0.01}
            value={settings.minimumCoefficientOfVariation}
          />
        </SettingsGroup>
        <SettingsGroup title="After the threshold">
          <AmountField
            label="Remove specks, radius"
            maximum={64}
            minimum={0}
            note={length(settings.openRadius) ?? '0 is off'}
            onChange={(openRadius) => patch({ openRadius })}
            step={1}
            unit="px"
            value={settings.openRadius}
          />
          <AmountField
            label="Close gaps, radius"
            maximum={64}
            minimum={0}
            note={length(settings.closeRadius) ?? '0 is off'}
            onChange={(closeRadius) => patch({ closeRadius })}
            step={1}
            unit="px"
            value={settings.closeRadius}
          />
          <CheckField
            checked={settings.fillHoles}
            label="Fill holes"
            onChange={(fillHoles) => patch({ fillHoles })}
          />
          <ChoiceField
            label="Pixels belong together"
            onChange={(connectivity) => patch({ connectivity: connectivity === '4' ? 4 : 8 })}
            options={[
              ['8', 'Also at corners'],
              ['4', 'Only at sides'],
            ]}
            value={settings.connectivity === 4 ? '4' : '8'}
          />
          {settings.watershed ? (
            <>
              <AmountField
                label="Centers apart by"
                minimum={1}
                note={length(settings.minimumPeakDistance)}
                onChange={(minimumPeakDistance) => patch({ minimumPeakDistance })}
                step={1}
                unit="px"
                value={settings.minimumPeakDistance}
              />
              <AmountField
                label="Smallest inner radius"
                minimum={0}
                note={length(settings.minimumPeakHeight) ?? '0 is off'}
                onChange={(minimumPeakHeight) => patch({ minimumPeakHeight })}
                step={0.5}
                unit="px"
                value={settings.minimumPeakHeight}
              />
            </>
          ) : null}
        </SettingsGroup>
        <SettingsGroup title="Which particles count">
          <ChoiceField
            label="Cut off by the edge"
            onChange={(edgePolicy) => patch({ edgePolicy })}
            options={[
              ['exclude', 'Leave out'],
              ['include', 'Count'],
            ]}
            value={settings.edgePolicy}
          />
          <CheckField
            checked={settings.clearBorder}
            label="Clear the border before separating"
            onChange={(clearBorder) => patch({ clearBorder })}
          />
          <AmountField
            label="Area from"
            minimum={0}
            note={area(settings.minimumArea)}
            onChange={(minimumArea) => patch({ minimumArea })}
            unit="px²"
            value={settings.minimumArea}
          />
          <AmountField
            label="Area to"
            minimum={0}
            note={settings.maximumArea >= 1e9 ? 'No limit' : area(settings.maximumArea)}
            onChange={(maximumArea) => patch({ maximumArea })}
            unit="px²"
            value={settings.maximumArea}
          />
          <AmountField
            label="Circularity from"
            maximum={1}
            minimum={0}
            note="1 is a circle"
            onChange={(minimumCircularity) => patch({ minimumCircularity })}
            step={0.01}
            value={settings.minimumCircularity}
          />
          <AmountField
            label="Circularity to"
            maximum={1}
            minimum={0}
            onChange={(maximumCircularity) => patch({ maximumCircularity })}
            step={0.01}
            value={settings.maximumCircularity}
          />
          <AmountField
            label="Aspect ratio from"
            minimum={1}
            note="1 is as long as wide"
            onChange={(minimumAspectRatio) => patch({ minimumAspectRatio })}
            step={0.1}
            value={settings.minimumAspectRatio}
          />
          <AmountField
            label="Aspect ratio to"
            minimum={1}
            note={settings.maximumAspectRatio >= 1e6 ? 'No limit' : undefined}
            onChange={(maximumAspectRatio) => patch({ maximumAspectRatio })}
            step={0.1}
            value={settings.maximumAspectRatio}
          />
          <AmountField
            label="Solidity from"
            maximum={1}
            minimum={0}
            note="1 has no dents"
            onChange={(minimumSolidity) => patch({ minimumSolidity })}
            step={0.01}
            value={settings.minimumSolidity}
          />
          <AmountField
            label="Solidity to"
            maximum={1}
            minimum={0}
            onChange={(maximumSolidity) => patch({ maximumSolidity })}
            step={0.01}
            value={settings.maximumSolidity}
          />
        </SettingsGroup>
        <SettingsGroup title="Use this again">
          <ol aria-label="Steps of this count" className="task-steps">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className="task-buttons">
            <Button onClick={onSaveRecipe}>Save as a recipe</Button>
            <Button onClick={onOpenScripts}>Open in Scripts</Button>
          </div>
        </SettingsGroup>
      </MoreSettings>
      <ChoiceField
        label="Draw them as"
        onChange={(overlayView) => patch({ overlayView })}
        options={OVERLAYS}
        value={settings.overlayView}
      />
      <RunTask
        busy={busy}
        estimate={estimate}
        label="Count particles"
        message={message}
        onCancel={onCancel}
        onClosePreview={onClosePreview}
        onRun={onRun}
      >
        <Button onClick={onPreview}>Preview</Button>
      </RunTask>
    </div>
  )
}
