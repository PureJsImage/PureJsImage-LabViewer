import type { EvidenceWorkerClient } from '@pji-workbench/imaging/evidence'
import { createScienceEvidenceClient } from '../evidence-client.js'

let client: EvidenceWorkerClient | undefined

/** The one client for papers, citations and their checks. Its Worker starts with the first call. */
export function useEvidence(): EvidenceWorkerClient {
  client ??= createScienceEvidenceClient()
  return client
}
