import { EvidenceWorkerClient } from '@pji-workbench/imaging/evidence'

/** Papers, citations and their checks. The Worker starts with the first call. */
export function createScienceEvidenceClient(): EvidenceWorkerClient {
  return new EvidenceWorkerClient({
    workerFactory: () =>
      new Worker(new URL('./evidence-worker-entry.ts', import.meta.url), {
        type: 'module',
        name: 'purejsimage-evidence',
      }),
  })
}
