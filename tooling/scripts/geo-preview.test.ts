import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const script = fileURLToPath(new URL('./geo-preview.ts', import.meta.url))
const preview = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'feature/maps' }

it('points root previews at the built Atlas assets only for the Geo preview build', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'geo preview '))
  const redirect = join(cwd, '.wrangler/deploy/config.json')
  const run = (env: NodeJS.ProcessEnv) =>
    execFileSync(process.execPath, [script], { cwd, env, stdio: 'pipe' })
  try {
    run({})
    run({ ...preview, WORKERS_CI_BRANCH: 'main' })
    run({ ...preview, WRANGLER_CI_OVERRIDE_NAME: 'purejsimage-materials-workbench' })
    expect(existsSync(redirect)).toBe(false)

    const config = join(cwd, 'apps/geo/dist/wrangler.json')
    await mkdir(join(cwd, 'apps/geo/dist'), { recursive: true })
    await writeFile(config, JSON.stringify({ name: 'purejsimage-materials-workbench' }))
    expect(() => run(preview)).toThrow(/purejsimage-geo/)
    expect(existsSync(redirect)).toBe(false)

    await writeFile(config, JSON.stringify({ name: 'purejsimage-geo' }))
    run(preview)
    run({ ...preview, WRANGLER_CI_OVERRIDE_NAME: 'purejsimage-geo' })
    expect(JSON.parse(await readFile(redirect, 'utf8'))).toEqual({
      configPath: '../../apps/geo/dist/wrangler.json',
    })
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})
