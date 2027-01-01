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
import { DEFAULT_FFT_WORKSPACE, type FftWorkspaceSettings } from './analysis-settings.js'
import type { ViewportRoi } from './viewport-roi.js'

const RARE = [
  'radialBins',
  'azimuthalBins',
  'peakThreshold',
  'minimumPeakDistance',
  'maximumPeaks',
  'maskKind',
  'minimumRadius',
  'maximumRadius',
  'notchX',
  'notchY',
  'notchRadius',
] as const satisfies readonly (keyof FftWorkspaceSettings)[]
/** One cycle per pixel is the unit of the mask, whatever the size of a pixel is. */
const PER_PIXEL = '1/px'

/** The Fourier transform of a rectangle, its peaks and its profiles. */
export function FrequencyTask({
  busy,
  estimate,
  message,
  onCancel,
  onChange,
  onRun,
  regions,
  settings,
}: {
  readonly busy: boolean
  readonly estimate: Estimate
  readonly message?: string | undefined
  readonly onCancel: () => void
  readonly onChange: (settings: FftWorkspaceSettings) => void
  readonly onRun: () => void
  readonly regions: readonly ViewportRoi[]
  readonly settings: FftWorkspaceSettings
}) {
  const patch = (next: Partial<FftWorkspaceSettings>): void => onChange({ ...settings, ...next })
  return (
    <div className="task-form">
      <RegionField
        kinds={['rectangle']}
        onChange={(roiId) => patch({ roiId })}
        regions={regions}
        value={settings.roiId}
      />
      <ChoiceField
        label="Show as"
        onChange={(spectrumDisplay) => patch({ spectrumDisplay })}
        options={[
          ['log1p', 'Log scale'],
          ['raw', 'Linear scale'],
        ]}
        value={settings.spectrumDisplay}
      />
      <MoreSettings
        changed={changedCount(settings, DEFAULT_FFT_WORKSPACE, RARE)}
        onReset={() =>
          patch(Object.fromEntries(RARE.map((name) => [name, DEFAULT_FFT_WORKSPACE[name]])))
        }
      >
        <SettingsGroup title="Peaks">
          <AmountField
            label="Higher than"
            minimum={0}
            note={settings.peakThreshold === 0 ? '0 is a tenth of the highest' : undefined}
            onChange={(peakThreshold) => patch({ peakThreshold })}
            value={settings.peakThreshold}
          />
          <AmountField
            label="Apart by at least"
            minimum={1}
            onChange={(minimumPeakDistance) => patch({ minimumPeakDistance })}
            unit="px"
            value={settings.minimumPeakDistance}
          />
          <AmountField
            label="At most"
            maximum={2048}
            minimum={1}
            onChange={(maximumPeaks) => patch({ maximumPeaks })}
            step={1}
            unit="peaks"
            value={settings.maximumPeaks}
          />
        </SettingsGroup>
        <SettingsGroup title="Profiles">
          <AmountField
            label="Steps from the center"
            maximum={4096}
            minimum={2}
            onChange={(radialBins) => patch({ radialBins })}
            step={1}
            value={settings.radialBins}
          />
          <AmountField
            label="Steps around the center"
            maximum={1440}
            minimum={8}
            onChange={(azimuthalBins) => patch({ azimuthalBins })}
            step={1}
            value={settings.azimuthalBins}
          />
        </SettingsGroup>
        <SettingsGroup title="Mask">
          <ChoiceField
            label="Make a mask"
            note="An extra output of this step. Picture and peaks stay as they are."
            onChange={(maskKind) => patch({ maskKind })}
            options={[
              ['none', 'None'],
              ['bandpass', 'Band'],
              ['notch', 'Two notches'],
            ]}
            value={settings.maskKind}
          />
          {settings.maskKind === 'bandpass' ? (
            <>
              <AmountField
                label="From"
                maximum={1}
                minimum={0}
                onChange={(minimumRadius) => patch({ minimumRadius })}
                step={0.01}
                unit={PER_PIXEL}
                value={settings.minimumRadius}
              />
              <AmountField
                label="To"
                maximum={1}
                minimum={0}
                onChange={(maximumRadius) => patch({ maximumRadius })}
                step={0.01}
                unit={PER_PIXEL}
                value={settings.maximumRadius}
              />
            </>
          ) : null}
          {settings.maskKind === 'notch' ? (
            <>
              <AmountField
                label="Center x"
                maximum={0.5}
                minimum={-0.5}
                onChange={(notchX) => patch({ notchX })}
                step={0.01}
                unit={PER_PIXEL}
                value={settings.notchX}
              />
              <AmountField
                label="Center y"
                maximum={0.5}
                minimum={-0.5}
                onChange={(notchY) => patch({ notchY })}
                step={0.01}
                unit={PER_PIXEL}
                value={settings.notchY}
              />
              <AmountField
                label="Radius"
                maximum={0.5}
                minimum={0}
                onChange={(notchRadius) => patch({ notchRadius })}
                step={0.01}
                unit={PER_PIXEL}
                value={settings.notchRadius}
              />
            </>
          ) : null}
        </SettingsGroup>
      </MoreSettings>
      <RunTask
        busy={busy}
        estimate={estimate}
        label="Transform"
        message={message}
        onCancel={onCancel}
        onRun={onRun}
      />
      <p className="task-note">
        Peaks give the distance between repeating lines (d-spacing). They do not name a crystal or a
        phase.
      </p>
    </div>
  )
}
