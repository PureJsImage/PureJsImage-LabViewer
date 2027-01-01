import { Button } from '@pji-workbench/ui'
import {
  AmountField,
  ChoiceField,
  type Estimate,
  MoreSettings,
  RunTask,
} from './analysis-fields.js'
import { THRESHOLD_COMPARISONS, type ThresholdSettings } from './analysis-settings.js'

/** One fixed threshold, and the connected regions past it. */
export function ThresholdTask({
  busy,
  channel,
  estimate,
  message,
  onApply,
  onCancel,
  onClosePreview,
  onChange,
  onPreview,
  onRun,
  settings,
  unit,
}: {
  readonly busy: boolean
  /** The component that is read, when a pixel has more than one. */
  readonly channel?: string | undefined
  readonly estimate: Estimate
  readonly message?: string | undefined
  readonly onApply: () => void
  readonly onCancel: () => void
  readonly onClosePreview?: (() => void) | undefined
  readonly onChange: (settings: ThresholdSettings) => void
  readonly onPreview: () => void
  readonly onRun: () => void
  readonly settings: ThresholdSettings
  readonly unit?: string | undefined
}) {
  const patch = (next: Partial<ThresholdSettings>): void => onChange({ ...settings, ...next })
  const ready = Number.isFinite(settings.threshold)
  return (
    <div className="task-form">
      <ChoiceField
        label="Comparison"
        onChange={(mode) => patch({ mode })}
        options={THRESHOLD_COMPARISONS}
        value={settings.mode}
      />
      <AmountField
        label="Threshold value"
        note={channel === undefined ? undefined : `In ${channel}`}
        onChange={(threshold) => patch({ threshold })}
        value={settings.threshold}
        {...(unit === undefined ? {} : { unit })}
      />
      <MoreSettings
        changed={settings.connectivity === 8 ? 0 : 1}
        onReset={() => patch({ connectivity: 8 })}
      >
        <ChoiceField
          label="Pixels belong together"
          onChange={(connectivity) => patch({ connectivity: connectivity === '4' ? 4 : 8 })}
          options={[
            ['8', 'Also at corners'],
            ['4', 'Only at sides'],
          ]}
          value={settings.connectivity === 4 ? '4' : '8'}
        />
      </MoreSettings>
      <RunTask
        busy={busy}
        estimate={estimate}
        label="Find connected regions"
        message={message}
        onCancel={onCancel}
        onClosePreview={onClosePreview}
        onRun={onRun}
      >
        <Button disabled={!ready} onClick={onPreview}>
          Preview threshold
        </Button>
        <Button
          disabled={!ready}
          onClick={onApply}
          title="Keep the threshold as a step of this project"
        >
          Apply threshold
        </Button>
      </RunTask>
      <p className="task-note">
        One region can hold several things that touch, or a part of one. This is not a count of
        cells or particles.
      </p>
    </div>
  )
}
