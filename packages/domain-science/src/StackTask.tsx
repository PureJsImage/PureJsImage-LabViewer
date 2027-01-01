import type { AxisDescriptor } from '@pji-workbench/contracts'
import {
  AmountField,
  ChoiceField,
  changedCount,
  type Estimate,
  MoreSettings,
  RunTask,
} from './analysis-fields.js'
import { defaultStack, STACK_MODES, type StackWorkspaceSettings } from './analysis-settings.js'

const NOTES: Readonly<Record<StackWorkspaceSettings['mode'], string>> = {
  mean: 'Each pixel becomes the mean of its values in these planes.',
  max: 'Each pixel becomes its largest value in these planes.',
  min: 'Each pixel becomes its smallest value in these planes.',
  sum: 'Each pixel becomes the sum of its values in these planes.',
  montage: 'All planes in one image, in rows from left to right.',
  statistics: 'Samples, minimum, maximum, mean and standard deviation of each plane.',
  align: 'Moves planes by whole pixels onto the reference plane, and lists how far each one moved.',
}
const RARE = [
  'minimumPeakRatio',
  'edgePolicy',
  'fillValue',
] as const satisfies readonly (keyof StackWorkspaceSettings)[]

/** Many planes of a stack become one image, one table, or an aligned stack. */
export function StackTask({
  axes,
  busy,
  estimate,
  message,
  onCancel,
  onChange,
  onRun,
  settings,
}: {
  /** The axes with several planes that are not on the screen. */
  readonly axes: readonly AxisDescriptor[]
  readonly busy: boolean
  readonly estimate: Estimate
  readonly message?: string | undefined
  readonly onCancel: () => void
  readonly onChange: (settings: StackWorkspaceSettings) => void
  readonly onRun: () => void
  readonly settings: StackWorkspaceSettings
}) {
  const patch = (next: Partial<StackWorkspaceSettings>): void => onChange({ ...settings, ...next })
  const axis = axes.find(({ id }) => id === settings.stackAxis)
  // Planes count from 1, as in the bar above the image.
  const plane = (
    label: string,
    index: number,
    change: (index: number) => Partial<StackWorkspaceSettings>,
  ) => (
    <AmountField
      label={label}
      maximum={axis?.length ?? 1}
      minimum={1}
      note={label === 'Last plane' ? `of ${axis?.length ?? 1}` : undefined}
      onChange={(number) => patch(change(number - 1))}
      step={1}
      value={index + 1}
    />
  )
  return (
    <div className="task-form">
      {axes.length < 2 ? null : (
        <ChoiceField
          label="Along"
          onChange={(id) => onChange(defaultStack(axes.find((candidate) => candidate.id === id)))}
          options={axes.map(({ id, length, name }) => [id, `${name ?? id}, ${length} planes`])}
          value={settings.stackAxis}
        />
      )}
      <ChoiceField
        label="Result"
        note={NOTES[settings.mode]}
        onChange={(mode) => patch({ mode })}
        options={STACK_MODES}
        value={settings.mode}
      />
      {plane('First plane', settings.startIndex, (startIndex) => ({ startIndex }))}
      {plane('Last plane', settings.endIndex, (endIndex) => ({ endIndex }))}
      {settings.mode === 'montage' ? (
        <AmountField
          label="Images in a row"
          minimum={1}
          onChange={(columns) => patch({ columns })}
          step={1}
          value={settings.columns}
        />
      ) : null}
      {settings.mode === 'align' ? (
        <>
          {plane('Reference plane', settings.referenceIndex, (referenceIndex) => ({
            referenceIndex,
          }))}
          <AmountField
            label="Largest move"
            minimum={0}
            onChange={(maximumShift) => patch({ maximumShift })}
            step={1}
            unit="px"
            value={settings.maximumShift}
          />
          <MoreSettings
            changed={changedCount(settings, defaultStack(axis), RARE)}
            onReset={() => {
              const { edgePolicy, fillValue, minimumPeakRatio } = defaultStack(axis)
              patch({ edgePolicy, fillValue, minimumPeakRatio })
            }}
          >
            <AmountField
              label="Clear match, at least"
              minimum={1}
              note="The best match divided by the second best"
              onChange={(minimumPeakRatio) => patch({ minimumPeakRatio })}
              step={0.1}
              value={settings.minimumPeakRatio}
            />
            <ChoiceField
              label="Edges"
              onChange={(edgePolicy) => patch({ edgePolicy })}
              options={[
                ['crop-overlap', 'Cut off'],
                ['pad', 'Fill with a value'],
              ]}
              value={settings.edgePolicy}
            />
            {settings.edgePolicy === 'pad' ? (
              <AmountField
                label="Value"
                onChange={(fillValue) => patch({ fillValue })}
                value={settings.fillValue}
              />
            ) : null}
          </MoreSettings>
        </>
      ) : null}
      <RunTask
        busy={busy}
        estimate={estimate}
        label={
          settings.mode === 'align'
            ? 'Align planes'
            : settings.mode === 'statistics'
              ? 'Measure planes'
              : 'Combine planes'
        }
        message={message}
        onCancel={onCancel}
        onRun={onRun}
      />
    </div>
  )
}
