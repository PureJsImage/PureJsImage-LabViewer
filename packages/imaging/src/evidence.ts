// An entry of its own: the index brings the whole catalog of image readers into a Worker.
export {
  type EvidenceCallOptions,
  type EvidenceRestartReason,
  EvidenceWorkerClient,
  type EvidenceWorkerClientOptions,
  type OpenPaperOptions,
} from './evidence-client.js'
export { EvidenceWorkerHost, installEvidenceWorker } from './evidence-worker.js'
