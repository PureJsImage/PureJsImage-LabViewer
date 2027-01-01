import type { EvidenceWorkerClient } from '@pji-workbench/imaging/evidence'

import { createScienceEvidenceClient } from '../src/evidence-client.js'

declare global {
  interface Window {
    evidence: EvidenceWorkerClient
    evidenceRestarts: string[]
  }
}

window.evidence = createScienceEvidenceClient()
window.evidenceRestarts = []
window.evidence.onRestart((reason) => window.evidenceRestarts.push(reason))
