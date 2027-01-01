import { scienceDomainProfile, scienceUiContributions } from '@pji-workbench/domain-science'
import { lazy, Suspense } from 'react'
import { WorkbenchApp } from './app/WorkbenchApp.js'
import type { PublicEnvironment } from './environment.js'

const UiLab = lazy(() => import('./app/UiLab.js').then(({ UiLab }) => ({ default: UiLab })))

export function App({ environment }: { readonly environment: PublicEnvironment }) {
  if (window.location.pathname === '/__ui-lab')
    return (
      <Suspense fallback={null}>
        <UiLab />
      </Suspense>
    )
  return (
    <WorkbenchApp
      environment={environment}
      profile={scienceDomainProfile}
      ui={scienceUiContributions}
    />
  )
}
