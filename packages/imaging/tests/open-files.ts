import { rpcRequest, type WorkerRequest, type WorkerResponse } from '@pji-workbench/contracts'

import type { ImagingWorkerHost } from '../src/index.js'

/** Runs the real Worker host behind the client, without a Worker. */
export class HostWorker extends EventTarget {
  /** Called when the host is done and before the client hears about it. */
  beforeAnswer?: (kind: WorkerResponse['kind']) => void

  constructor(readonly host: ImagingWorkerHost) {
    super()
  }
  postMessage(message: unknown): void {
    void this.host.handle(message).then(({ response }) => {
      this.beforeAnswer?.(response.kind)
      this.dispatchEvent(new MessageEvent<WorkerResponse>('message', { data: response }))
    })
  }
  terminate(): void {
    void this.host.dispose()
  }
}

/** The request to open the first file. The others are its companions. */
export function openRequest(files: readonly File[], requestId = 'open'): WorkerRequest {
  return rpcRequest(requestId, 'source.open-local', {
    generation: 1,
    primaryId: 'file-0',
    files: files.map((file, index) => ({
      id: `file-${index}`,
      name: file.name,
      size: file.size,
      type: file.type,
      lastModified: file.lastModified,
      blob: file,
    })),
  })
}

/** An ENVI cube with one band after the other. A sample is 1000 * band + 10 * y + x. */
export function enviFiles(size: {
  width: number
  height: number
  bands: number
}): readonly [header: File, data: File] {
  const { width, height, bands } = size
  const header = [
    'ENVI',
    `samples = ${width}`,
    `lines = ${height}`,
    `bands = ${bands}`,
    'header offset = 0',
    'file type = ENVI Standard',
    'data type = 4',
    'interleave = bsq',
    'byte order = 0',
    'wavelength units = nm',
    `wavelength = {${Array.from({ length: bands }, (_, band) => 400 + 10 * band).join(', ')}}`,
    '',
  ].join('\n')
  const values = Float32Array.from(
    { length: width * height * bands },
    (_, i) =>
      1000 * Math.floor(i / (width * height)) + 10 * (Math.floor(i / width) % height) + (i % width),
  )
  return [
    new File([header], 'scan.hdr', { lastModified: 1 }),
    new File([values], 'scan.img', { lastModified: 1 }),
  ]
}
