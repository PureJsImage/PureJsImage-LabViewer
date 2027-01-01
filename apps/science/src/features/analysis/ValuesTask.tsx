import { TaskButtons } from '@pji-workbench/domain-science'
import { Button } from '@pji-workbench/ui'
import type { Measurements } from '../../app/useMeasurements.js'

/** How the values of one drawn region are spread. */
export function ValuesTask({
  busy,
  measurements,
  message,
  onCancel,
}: {
  readonly busy: boolean
  readonly measurements: Measurements
  readonly message?: string | undefined
  readonly onCancel: () => void
}) {
  const { measureSelectedRoi, planeRois, selectedOnPlane, selectRoi } = measurements
  const shape = selectedOnPlane?.geometry.kind
  const isLine = shape === 'line-segment' || shape === 'polyline'
  const kind = isLine ? 'profile' : 'histogram'
  return (
    <div className="task-form">
      {planeRois.length === 0 ? null : (
        <div className="task-field">
          <label htmlFor="values-region">Region</label>
          <select
            id="values-region"
            onChange={({ currentTarget }) => selectRoi(currentTarget.value || undefined)}
            value={selectedOnPlane?.id ?? ''}
          >
            <option value="">Choose a region</option>
            {planeRois.map(({ id, name }) => (
              <option key={id} value={id}>
                {name ?? id}
              </option>
            ))}
          </select>
        </div>
      )}
      <p className="task-note">
        {selectedOnPlane === undefined
          ? 'Draw or select a region to see how its values are spread. A line gives a profile, every other shape a histogram.'
          : isLine
            ? 'The values along this line.'
            : shape === 'point'
              ? 'A point has one value only. It is in the Measure tab.'
              : 'How often each value occurs in this region.'}
      </p>
      <div className="task-run">
        <TaskButtons busy={busy}>
          {busy ? (
            <Button onClick={onCancel}>Cancel</Button>
          ) : (
            <Button
              className="task-main"
              disabled={selectedOnPlane === undefined || shape === 'point'}
              onClick={() => measureSelectedRoi(kind)}
              variant="primary"
            >
              {isLine ? 'Line profile' : 'Histogram'}
            </Button>
          )}
        </TaskButtons>
        {busy ? <progress aria-label="Working" className="task-progress" /> : null}
        <p aria-live="polite" className="task-message">
          {message}
        </p>
      </div>
    </div>
  )
}
