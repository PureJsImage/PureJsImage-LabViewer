import { mkdir, readFile, writeFile } from 'node:fs/promises'

// The Vite plugin writes its Wrangler redirect inside apps/geo. Cloudflare
// can start the preview command from the workspace root after build:geo.
const { WORKERS_CI, WORKERS_CI_BRANCH, WRANGLER_CI_OVERRIDE_NAME } = process.env
if (
  WORKERS_CI === '1' &&
  WORKERS_CI_BRANCH &&
  WORKERS_CI_BRANCH !== 'main' &&
  (!WRANGLER_CI_OVERRIDE_NAME || WRANGLER_CI_OVERRIDE_NAME === 'purejsimage-geo')
) {
  const config = 'apps/geo/dist/wrangler.json'
  const worker: unknown = JSON.parse(await readFile(config, 'utf8'))
  if (
    !worker ||
    typeof worker !== 'object' ||
    !('name' in worker) ||
    worker.name !== 'purejsimage-geo'
  ) {
    throw new Error('Expected the generated Wrangler configuration for purejsimage-geo.')
  }
  await mkdir('.wrangler/deploy', { recursive: true })
  await writeFile('.wrangler/deploy/config.json', JSON.stringify({ configPath: `../../${config}` }))
}
