import type { ReaderDescriptor } from '@pji-workbench/contracts'
import { fileAcceptForReaders, SUPPORTED_READERS } from '@pji-workbench/imaging'
import {
  type ExampleScenarioV1,
  enabledExampleScenarios,
  researchExampleScenarios,
} from '@pji-workbench/test-corpus'

import type { HeadlessDomainProfile } from './domain-profile.js'

export { fileAcceptForReaders }
export const registeredReaderIds = Object.freeze(SUPPORTED_READERS.map(({ id }) => id))

export function readersForProfile(
  profile: Pick<HeadlessDomainProfile<unknown>, 'readerIds'>,
  catalog: readonly ReaderDescriptor[] = SUPPORTED_READERS,
): readonly ReaderDescriptor[] {
  const allowed = new Set(profile.readerIds)
  const selected = catalog.filter(({ id }) => allowed.has(id))
  if (selected.length !== profile.readerIds.length) {
    const found = new Set(selected.map(({ id }) => id))
    const missing = profile.readerIds.filter((id) => !found.has(id))
    throw new Error(`Unknown reader ids in domain profile: ${missing.join(', ')}`)
  }
  return selected
}

export function fileAcceptForProfile(
  profile: Pick<HeadlessDomainProfile<unknown>, 'readerIds'>,
): string {
  return fileAcceptForReaders(readersForProfile(profile))
}

export function exampleScenariosForProfile(
  profile: Pick<HeadlessDomainProfile<unknown>, 'exampleScenarioIds'>,
  catalog: readonly ExampleScenarioV1[] = enabledExampleScenarios(),
): readonly ExampleScenarioV1[] {
  const byId = new Map(catalog.map((scenario) => [scenario.id, scenario]))
  return profile.exampleScenarioIds.map((id) => {
    const scenario = byId.get(id)
    if (scenario === undefined) throw new Error(`Unknown example scenario in domain profile: ${id}`)
    return scenario
  })
}

export function researchExampleScenariosForProfile(): readonly ExampleScenarioV1[] {
  return researchExampleScenarios()
}
