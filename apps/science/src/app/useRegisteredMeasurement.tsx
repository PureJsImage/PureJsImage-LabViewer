import type {
  OpenedDatasetDescriptor,
  RegisteredCounts,
  RegisteredOverview,
  RpcJsonObject,
} from '@pji-workbench/contracts'
import type { ViewportRoi } from '@pji-workbench/domain-science'
import { type ImagingWorkerClient, registeredAvailable } from '@pji-workbench/imaging'
import { Button, Icon } from '@pji-workbench/ui'
import { rpcObject } from '@pji-workbench/workbench-core'
import { useEffect, useRef, useState } from 'react'
import { downloadBlob } from '../features/export.js'
import { DetectorGrid, RegisteredResults } from './RegisteredResults.js'

// The published Science entry should carry only the unavailable message.
if (registeredAvailable) void import('./registered.css')

interface Context {
  readonly client: ImagingWorkerClient
  readonly opened: OpenedDatasetDescriptor | undefined
  readonly localGsf: boolean
  readonly originalPlane: boolean
  readonly ready: boolean
  readonly rois: readonly ViewportRoi[]
  readonly selected: ViewportRoi | undefined
  readonly select: (id?: string) => void
  readonly open: (
    prepare: (signal: AbortSignal) => Promise<File>,
  ) => Promise<OpenedDatasetDescriptor | undefined>
  readonly inspect: () => void
  readonly draw: () => void
  readonly show: () => void
}

interface Outcome {
  readonly key: string
  readonly plan: RegisteredOverview
  readonly counts?: RegisteredCounts
}

function evidence(plan: RegisteredOverview) {
  const { image, detector } = plan
  return (
    <>
      <div className="eds-plan">
        <DetectorGrid plan={plan} />
        <div>
          <strong>
            {plan.selected} native {plan.selected === 1 ? 'pixel' : 'pixels'}
          </strong>
          <span>{plan.clipped ? 'Partial image overlap' : 'Inside map bounds'}</span>
          <span>
            {plan.calls} map {plan.calls === 1 ? 'read' : 'reads'} · {plan.bins} bins
          </span>
          <span>{plan.patchCount} image patches</span>
        </div>
      </div>
      <strong>{plan.model}</strong>
      {plan.fitRms !== null ? (
        <span>
          Fit RMS {Number(plan.fitRms.toPrecision(5))} px · Held out{' '}
          {plan.checkpointRms === null ? 'none' : `${Number(plan.checkpointRms.toPrecision(5))} px`}
        </span>
      ) : null}
      <span>Image → detector · physical alignment unverified</span>
      <details>
        <summary>Calibration and transform</summary>
        <dl>
          <dt>
            GSF · {image.width} × {image.height}
          </dt>
          <dd>
            X {image.x}
            <br />Y {image.y}
          </dd>
          <dt>
            EDAX · {detector.width} × {detector.height}
          </dt>
          <dd>
            X {detector.x}
            <br />Y {detector.y}
            <br />
            Energy {plan.energy}
          </dd>
          <dt>Forward matrix in pixels</dt>
          <dd>
            {plan.matrix.slice(0, 3).join(' ')}
            <br />
            {plan.matrix.slice(3).join(' ')}
          </dd>
          <dt>ROI · {plan.region}</dt>
          <dd>{plan.windows.map((w) => `${w.name} [${w.from}, ${w.to}] ${w.unit}`).join(' · ')}</dd>
          <dt>Pair ID</dt>
          <dd>{plan.pair}</dd>
        </dl>
      </details>
      <span>
        Measurement scans {plan.identityBytes.toLocaleString('en-US')} bytes twice to confirm the
        files. New ZIPs include native samples.
      </span>
    </>
  )
}

async function exampleFiles(signal: AbortSignal) {
  return Promise.all(
    ['image.gsf', 'map.spd', 'map.spc', 'field.ipr', 'request.json'].map(async (name) => {
      const result = await fetch(`/registered-control/${name}`, {
        signal,
        mode: 'same-origin',
        redirect: 'error',
      })
      if (!result.ok) throw new Error('Rebuild the local Science example.')
      const blob = await result.blob()
      if (blob.size > 16384) throw new Error('Unexpected example file size.')
      return new File([blob], name, { lastModified: 0 })
    }),
  )
}

function useUnavailable(ctx: Context) {
  return {
    inspector: ctx.localGsf ? (
      <p className="panel-placeholder">Linked EDS requires the local Science build.</p>
    ) : null,
    launch: null,
    results: undefined,
    busy: false,
    marker: undefined,
    outline: undefined,
  }
}

export const useRegisteredMeasurement = registeredAvailable ? useLinked : useUnavailable

function useLinked(ctx: Context) {
  const { opened, selected } = ctx
  const [handle, setHandle] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)
  const [index, setIndex] = useState<number>()
  const [outcome, setOutcome] = useState<Outcome>()
  const [attachments, setAttachments] = useState<readonly File[]>([])
  const names = attachments.map((file) => file.name).join(' · ')
  const archive = useRef<Blob | undefined>(undefined)
  const controller = useRef<AbortController | undefined>(undefined)
  const mountedId = opened?.handleId
  const key = JSON.stringify([
    mountedId,
    opened?.generation,
    ctx.originalPlane,
    ctx.ready,
    selected,
  ])
  useEffect(() => {
    // Changing the image, calibration or ROI invalidates the plan and any pending reply together.
    setOutcome((current) => (current?.key === key ? current : undefined))
    setNotice(undefined)
    setBusy(false)
    return () => {
      controller.current?.abort()
      archive.current = undefined
    }
  }, [key])
  useEffect(() => {
    if (handle && handle !== mountedId) {
      setAttachments([])
      setHandle(undefined)
    }
  }, [handle, mountedId])

  function attach(files: readonly File[], id: string) {
    controller.current?.abort()
    archive.current = undefined
    setBusy(false)
    setOutcome(undefined)
    setNotice(undefined)
    setAttachments(files.length <= 4 ? files : [])
    setHandle(id)
    if (files.length > 4) setNotice('Choose one SPD map, its request and at most two sidecars.')
  }

  async function example() {
    let parts: File[] = []
    const dataset = await ctx.open(async (signal) => {
      const [image, ...files] = await exampleFiles(signal)
      if (!image) throw new Error('The generated image is unavailable.')
      parts = files
      return image
    })
    if (dataset) {
      attach(parts, dataset.handleId)
      ctx.inspect()
    }
  }

  const attached = !!opened && handle === mountedId && names.length > 0
  const current = outcome?.key === key ? outcome : undefined
  const { plan, counts } = current ?? {}
  const pixel = counts?.pixels.find((p) => p.index === index) ?? counts?.pixels[0]
  const canMeasure = ctx.ready && ctx.localGsf && ctx.originalPlane
  const eligible =
    !selected || selected.geometry.kind === 'rectangle' || selected.geometry.kind === 'polygon'
  const replay = attached && !selected && attachments.some((f) => /\.zip$/iu.test(f.name))

  async function run(operation: 'plan' | 'measure') {
    if (
      !opened ||
      !canMeasure ||
      !eligible ||
      !attached ||
      busy ||
      (operation === 'measure' && !plan)
    )
      return
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setNotice(undefined)
    setOutcome(undefined)
    setIndex(undefined)
    archive.current = undefined
    try {
      const roi: RpcJsonObject | undefined = selected ? rpcObject(selected) : undefined
      if (selected && !roi) throw new Error('Select a valid area ROI.')
      const reply = await ctx.client.registeredMeasurement(
        {
          operation,
          datasetHandleId: opened.handleId,
          generation: opened.generation,
          files: attachments.map((file, i) => ({
            id: `eds-${i}`,
            name: file.name,
            type: file.type,
            size: file.size,
            lastModified: file.lastModified,
            blob: file,
          })),
          ...(roi ? { roi } : {}),
        },
        request.signal,
      )
      request.signal.throwIfAborted()
      if (reply.kind === 'measured') {
        archive.current = new Blob([reply.zip], { type: 'application/zip' })
        setOutcome({ key, plan: reply.plan, counts: reply.counts })
        setShown(true)
        ctx.show()
      } else setOutcome({ key, plan: reply.plan })
    } catch (error) {
      if (!request.signal.aborted)
        setNotice(error instanceof Error ? error.message : 'Unable to measure these files.')
    } finally {
      if (controller.current === request) setBusy(false)
    }
  }

  function cancel() {
    controller.current?.abort()
    setBusy(false)
    setNotice('Cancelled. No result saved.')
  }
  const results =
    shown && plan && counts && pixel ? (
      <RegisteredResults
        plan={plan}
        counts={counts}
        active={pixel}
        select={setIndex}
        hide={() => setShown(false)}
        download={() => {
          if (archive.current) downloadBlob(archive.current, 'registered-result.zip')
        }}
      />
    ) : undefined

  const launch = (
    <Button className="welcome__sample" onClick={() => void example()} variant="ghost">
      <Icon name="chart" size={16} />
      Open linked EDS example<span>10 × 8 → 5 × 4</span>
    </Button>
  )

  const inspector = (
    <section aria-label="Linked EDS" className="eds-inspector">
      <header>
        <h3>Linked EDS</h3>
        <span>On device</span>
      </header>
      {ctx.localGsf && opened ? (
        <>
          <div className="button-row">
            <label className="eds-files">
              Choose EDAX files
              <input
                type="file"
                accept=".spd,.spc,.ipr,.json,.zip"
                multiple
                disabled={busy}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  if (files.length) attach(files, opened.handleId)
                  event.target.value = ''
                }}
              />
            </label>
            {attached ? (
              <label className="eds-files">
                Reopen job
                <input
                  type="file"
                  accept=".zip"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) {
                      attach(
                        [...attachments.filter((f) => !/\.(?:zip|json)$/iu.test(f.name)), file],
                        opened.handleId,
                      )
                      if (selected) ctx.select()
                    }
                    event.target.value = ''
                  }}
                />
              </label>
            ) : null}
          </div>
          <small>
            {names ||
              'Select the SPD, its request JSON or saved ZIP, and any SPC and IPR used for calibration.'}
          </small>
          <label>
            Region to count
            <select
              value={selected?.id ?? ''}
              disabled={busy}
              onChange={(event) => ctx.select(event.target.value || undefined)}
            >
              <option value="">Region in saved request</option>
              {ctx.rois.map((roi) => (
                <option key={roi.id} value={roi.id}>
                  {roi.name ?? roi.id}
                </option>
              ))}
            </select>
          </label>
          {!ctx.originalPlane ? (
            <p>Restore the original XY plane and remove calibration overrides before counting.</p>
          ) : null}
          {!eligible ? <p>Choose a rectangle or a polygon.</p> : null}
          {plan ? evidence(plan) : null}
          <div className="button-row">
            {busy ? (
              <Button onClick={cancel}>Cancel EDS</Button>
            ) : (
              <>
                <Button
                  variant="primary"
                  disabled={!eligible || !canMeasure || !attached}
                  onClick={() => void run(plan ? 'measure' : 'plan')}
                >
                  {!plan ? 'Inspect pair' : replay ? 'Verify originals' : 'Measure counts'}
                </Button>
                <Button onClick={ctx.draw}>Draw ROI</Button>
                {counts ? (
                  <Button
                    onClick={() => {
                      setShown(true)
                      ctx.show()
                    }}
                  >
                    Show counts
                  </Button>
                ) : null}
              </>
            )}
          </div>
          <span role="status">
            {busy
              ? 'Reading local files…'
              : (notice ?? (counts ? `${counts.total} native counts · See Results` : ''))}
          </span>
        </>
      ) : (
        <span>Open a GSF microscope image and attach its EDAX files.</span>
      )}
      {!attached ? (
        <Button disabled={busy} onClick={() => void example()}>
          Open linked EDS example
        </Button>
      ) : null}
    </section>
  )
  return {
    inspector,
    launch,
    results,
    busy,
    outline: !selected && (!counts || results) ? plan?.imagePoints : undefined,
    // The viewport adds 0.5 to the index. The inverse map already returned a center.
    marker: results && pixel ? { x: pixel.x - 0.5, y: pixel.y - 0.5 } : undefined,
  }
}
