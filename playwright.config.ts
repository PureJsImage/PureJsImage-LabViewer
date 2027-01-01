import { defineConfig, devices } from '@playwright/test'

// A recording costs about a fifth of the time of a test. CI runs a failed test again, and records
// that run. A computer at home does not repeat, so it records each run and keeps the failed ones.
const record = process.env.CI ? 'on-first-retry' : 'retain-on-failure'

/**
 * The numbers, words and saved files that these tests check do not depend on the browser. So a pull
 * request runs them in Chrome only. After a merge, and on a computer at home, all tests run in all
 * three browsers. A new file runs in all of them until it is added here.
 */
const ONE_BROWSER_IS_ENOUGH = [
  '**/analysis-results.spec.ts',
  '**/citation.spec.ts',
  '**/failed-open.spec.ts',
  '**/files-panel.spec.ts',
  '**/image-levels.spec.ts',
  '**/info.spec.ts',
  '**/mark-words.spec.ts',
  '**/open-progress.spec.ts',
  '**/paper.spec.ts',
  '**/paper-app.spec.ts',
  '**/paper-project.spec.ts',
  '**/place.spec.ts',
  '**/project-identity.spec.ts',
  '**/saved-steps.spec.ts',
  '**/spectrum.spec.ts',
  '**/start-page.spec.ts',
  '**/trust.spec.ts',
  '**/view-number.spec.ts',
]
// biome-ignore lint/suspicious/noUndeclaredEnvVars: CI job env; e2e is not a Turbo task
const testIgnore = process.env['E2E_SCOPE'] === 'pull-request' ? ONE_BROWSER_IS_ENOUGH : []

export default defineConfig({
  testDir: './apps-e2e/science/tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  updateSnapshots: 'none',
  retries: process.env.CI ? 2 : 0,
  // The computers of CI have four cores. A third worker makes the suite a fifth faster.
  workers: process.env.CI ? 3 : '50%',
  outputDir: 'test-results/science',
  reporter: process.env.CI
    ? [
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
        ['json', { outputFile: 'test-results/science/results.json' }],
        ['./apps-e2e/science/scenario-reporter.ts'],
      ]
    : [
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
        ['./apps-e2e/science/scenario-reporter.ts'],
      ],
  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      maxDiffPixelRatio: 0.025,
      pathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-{projectName}-{platform}{ext}',
    },
  },
  use: {
    baseURL: 'http://127.0.0.1:4173',
    colorScheme: 'dark',
    deviceScaleFactor: 1,
    locale: 'en-US',
    reducedMotion: 'reduce',
    timezoneId: 'UTC',
    trace: record,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    video: record,
  },
  webServer: {
    command:
      'corepack pnpm --filter @pji-workbench/science build && corepack pnpm --filter @pji-workbench/science preview --host 127.0.0.1 --port 4173',
    env: {
      MINIFLARE_REGISTRY_PATH: '.wrangler/playwright-registry',
      VITE_APP_ENV: 'test',
      WRANGLER_LOG_PATH: '.wrangler/playwright.log',
      WRANGLER_SEND_METRICS: 'false',
    },
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chrome',
        launchOptions: { chromiumSandbox: true },
        deviceScaleFactor: 1,
      },
    },
    {
      name: 'firefox',
      testIgnore,
      use: { ...devices['Desktop Firefox'], deviceScaleFactor: 1 },
    },
    {
      name: 'webkit',
      testIgnore,
      use: { ...devices['Desktop Safari'], deviceScaleFactor: 1 },
    },
  ],
})
