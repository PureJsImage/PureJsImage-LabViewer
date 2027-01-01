import {
  formatBytes,
  formatCount,
  type OpenedDatasetDescriptor,
  type RegisteredCounts,
  type RegisteredOverview,
  type RpcJsonObject,
} from '@pji-workbench/contracts'
import type { ViewportRoi } from '@pji-workbench/domain-science'
import { TaskButtons } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button } from '@pji-workbench/ui'
import { rpcObject } from '@pji-workbench/workbench-core'
import { useEffect, useRef, useState } from 'react'
import { downloadBlob } from '../features/export.js'
import { DetectorGrid, RegisteredResults } from './RegisteredResults.js'

import './registered.css'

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
  /** The name of a saved file, after the name of the image. */
  readonly exportName: (ending: string) => string
  readonly show: () => void
}

interface Outcome {
  readonly key: string
  readonly plan: RegisteredOverview
  readonly counts?: RegisteredCounts
}

function pixels(value: number): string {
  return `${Number(value.toPrecision(5))} px`
}

/** What the files say about the region before anything is counted. */
function evidence(plan: RegisteredOverview) {
  const { image, detector } = plan
  return (
    <>
      <div className="eds-plan">
        <DetectorGrid plan={plan} />
        <div>
          <strong>
            {plan.selected} map {plan.selected === 1 ? 'pixel' : 'pixels'}
          </strong>
          <p>
            {plan.clipped
              ? 'A part of the region is outside the map. Only the rest is counted.'
              : 'The whole region is on the map.'}
          </p>
        </div>
      </div>
      <p>
        The files say where the map lies on the image. Nobody has checked this place on the sample.
      </p>
      {plan.fitRms === null ? null : (
        <p>
          Fit error (RMS): {pixels(plan.fitRms)}. At points that the fit did not use:{' '}
          {plan.checkpointRms === null ? 'not known' : pixels(plan.checkpointRms)}.
        </p>
      )}
      <p className="task-note">
        Counting reads {formatBytes(plan.identityBytes)} twice, to be sure that the files stay the
        same.
      </p>
      <details className="task-more">
        <summary>How the image and the map fit</summary>
        <dl className="task-terms task-terms--long task-more__body">
          <div>
            <dt>Model</dt>
            <dd>{plan.model}</dd>
          </div>
          <div>
            <dt>
              Image (GSF), {image.width} × {image.height} px
            </dt>
            <dd>
              X {image.x}
              <br />Y {image.y}
            </dd>
          </div>
          <div>
            <dt>
              Map (EDAX), {detector.width} × {detector.height} px
            </dt>
            <dd>
              X {detector.x}
              <br />Y {detector.y}
              <br />
              Energy {plan.energy}, {plan.bins} bins
            </dd>
          </div>
          <div>
            <dt>From image pixels to map pixels</dt>
            <dd className="task-code">
              {plan.matrix.slice(0, 3).join(' ')}
              <br />
              {plan.matrix.slice(3).join(' ')}
            </dd>
          </div>
          <div>
            <dt>Region</dt>
            <dd>{plan.region}</dd>
          </div>
          <div>
            <dt>Energy windows</dt>
            <dd>
              {plan.windows.map((w) => `${w.name} ${w.from} to ${w.to} ${w.unit}`).join(', ')}
            </dd>
          </div>
          <div>
            <dt>Work</dt>
            <dd>
              {plan.calls} {plan.calls === 1 ? 'read' : 'reads'} of the map, {plan.patchCount} image
              patches
            </dd>
          </div>
          <div>
            <dt>Pair ID</dt>
            <dd className="task-code">{plan.pair}</dd>
          </div>
        </dl>
      </details>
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
      if (!result.ok) throw new Error('Could not load the linked EDS example.')
      const blob = await result.blob()
      if (blob.size > 16384) throw new Error('Unexpected example file size.')
      return new File([blob], name, { lastModified: 0 })
    }),
  )
}

export function useRegisteredMeasurement(ctx: Context) {
  const { opened, selected } = ctx
  const [handle, setHandle] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)
  const [index, setIndex] = useState<number>()
  const [outcome, setOutcome] = useState<Outcome>()
  const [attachments, setAttachments] = useState<readonly File[]>([])
  const archive = useRef<Blob | undefined>(undefined)
  const controller = useRef<AbortController | undefined>(undefined)
  const runArea = useRef<HTMLDivElement>(null)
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
    if (files.length > 4)
      setNotice('Choose at most four files: the SPD, its request, the SPC and the IPR.')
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

  const attached = !!opened && handle === mountedId && attachments.length > 0
  const current = outcome?.key === key ? outcome : undefined
  const { plan, counts } = current ?? {}
  const pixel = counts?.pixels.find((p) => p.index === index) ?? counts?.pixels[0]
  useEffect(() => {
    // What the files say stands above the next button, and would push it out of sight.
    if (plan !== undefined) runArea.current?.scrollIntoView({ block: 'nearest' })
  }, [plan])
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
      if (selected && !roi) throw new Error('Select a rectangle or a polygon.')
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
        setNotice(error instanceof Error ? error.message : 'These files could not be counted.')
    } finally {
      if (controller.current === request) setBusy(false)
    }
  }

  function cancel() {
    controller.current?.abort()
    setBusy(false)
    setNotice('Cancelled. Nothing was counted.')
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
          if (archive.current) downloadBlob(archive.current, ctx.exportName('eds-counts.zip'))
        }}
      />
    ) : undefined

  // Only a GSF image of this computer can have EDAX files. The example is in the library.
  const inspector = !(ctx.localGsf && opened) ? null : (
    <div className="task-form">
      {attachments.length === 0 ? (
        <p className="task-note">
          Choose the map (SPD) and its request (JSON or a saved ZIP). Add the SPC and the IPR when
          the calibration used them.
        </p>
      ) : (
        <ul aria-label="EDAX files" className="eds-names">
          {attachments.map(({ name }) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      )}
      <div className="task-buttons">
        <label className="eds-files" data-main={attached ? undefined : 'true'}>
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
            Open saved ZIP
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
      <div className="task-field">
        <label htmlFor="eds-region">Region to count</label>
        <select
          id="eds-region"
          value={selected?.id ?? ''}
          disabled={busy}
          onChange={(event) => ctx.select(event.target.value || undefined)}
        >
          <option value="">From the files</option>
          {ctx.rois.map((roi) => (
            <option key={roi.id} value={roi.id}>
              {roi.name ?? roi.id}
            </option>
          ))}
        </select>
      </div>
      <button className="task-link" disabled={busy} onClick={ctx.draw} type="button">
        Draw a region
      </button>
      {!ctx.originalPlane ? (
        <p className="task-refused">
          Counting needs the image as it is in the file. Go back to the full image, and remove a
          pixel size that you set yourself.
        </p>
      ) : null}
      {!eligible ? <p className="task-refused">Choose a rectangle or a polygon.</p> : null}
      {plan ? evidence(plan) : null}
      <div className="task-run" ref={runArea}>
        <TaskButtons busy={busy}>
          {busy ? (
            <Button onClick={cancel}>Cancel</Button>
          ) : (
            <>
              <Button
                className="task-main"
                variant={attached ? 'primary' : 'secondary'}
                disabled={!eligible || !canMeasure || !attached}
                onClick={() => void run(plan ? 'measure' : 'plan')}
              >
                {!plan ? 'Check the files' : replay ? 'Compare with the files' : 'Count X-rays'}
              </Button>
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
        </TaskButtons>
        {busy ? <progress aria-label="Working" className="task-progress" /> : null}
        <p className="task-message" role="status">
          {busy
            ? 'Reading the files on this computer…'
            : (notice ??
              (counts ? `${formatCount(counts.total)} counts. The Results panel shows them.` : ''))}
        </p>
      </div>
    </div>
  )
  return {
    inspector,
    openExample: example,
    results,
    busy,
    outline: !selected && (!counts || results) ? plan?.imagePoints : undefined,
    // The viewport adds 0.5 to the index. The inverse map already returned a center.
    marker: results && pixel ? { x: pixel.x - 0.5, y: pixel.y - 0.5 } : undefined,
  }
}

export type RegisteredMeasurement = ReturnType<typeof useRegisteredMeasurement>
