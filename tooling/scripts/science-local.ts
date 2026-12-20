import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const [action, requested, ...extra] = process.argv.slice(2).filter((arg) => arg !== '--')
assert(
  (action === 'dev' || action === 'test') && !extra.length,
  'Use dev:science:local or test:science:local with one library directory.',
)
const library = resolve(root, requested ?? '../PureJsImage')
const examples = join(library, 'examples/registered-measurements')
const hint = `Build PureJsImage first. In ${library} run: nvm use && npm run build`
const required = ['dist/analysis/registered/index.js', 'dist/analysis/measurements/node.js']
if (
  !existsSync(join(examples, 'prepare.ts')) ||
  required.some((entry) => !existsSync(join(library, entry)))
)
  throw new Error(hint)
const { PJI_LIBRARY_NODE, NVM_DIR, PJI_KEEP_STAGE } = process.env
const version = (await readFile(join(library, '.nvmrc'), 'utf8')).trim().replace(/^v/u, '')
const node =
  PJI_LIBRARY_NODE ??
  join(NVM_DIR ?? join(homedir(), '.nvm'), 'versions/node', `v${version}`, 'bin/node')
if (
  !existsSync(node) ||
  execFileSync(node, ['-p', 'process.versions.node'], { encoding: 'utf8' }).trim() !== version
)
  throw new Error(`Set PJI_LIBRARY_NODE to the Node ${version} executable for ${library}.`)
const env = { ...process.env, PATH: `${dirname(node)}:${process.env['PATH']}` }
const stage = await mkdtemp(join(tmpdir(), 'pji-science-'))
const keep = PJI_KEEP_STAGE === '1'
const consumers: string[] = []

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function pack() {
  const output = execFileSync(
    'npm',
    ['pack', '--ignore-scripts', '--json', '--offline', '--pack-destination', stage],
    { cwd: library, env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  )
  const info: unknown = JSON.parse(output)
  assert(Array.isArray(info) && info.length === 1)
  const file: unknown = info[0]
  assert(
    record(file) &&
      file['name'] === 'purejsimage' &&
      typeof file['version'] === 'string' &&
      typeof file['integrity'] === 'string',
  )
  const contents: unknown = file['files']
  assert(Array.isArray(contents))
  const paths = new Set(contents.map((entry: unknown) => (record(entry) ? entry['path'] : null)))
  assert(
    required.every((path) => paths.has(path)),
    hint,
  )
  const name = file['filename']
  assert(typeof name === 'string' && basename(name) === name && name.endsWith('.tgz'))
  console.log(`${library} → ${name} (${file['integrity']})`)
  return { name, version: file['version'], integrity: file['integrity'] }
}

const configs = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'turbo.json',
  'playwright.config.ts',
  'apps-e2e/science/scenario-reporter.ts',
  'apps-e2e/science/tests/support/scenario-evidence.ts',
  'apps-e2e/science/tests/support/workbench.ts',
  'apps/science/index.html',
  'apps/science/vite.config.ts',
  'apps/science/wrangler.jsonc',
  'apps/science/public/_headers',
  'apps/science/public/purejsimage.png',
])

function inWorkspace(path: string) {
  return (
    configs.has(path) ||
    /^tooling\/typescript\/\w+\.json$/u.test(path) ||
    /^(?:packages|apps|apps-e2e)\/[\w-]+\/(?:package|tsconfig(?:\.\w+)?)\.json$/u.test(path) ||
    /^(?:apps\/science|packages\/[\w-]+)\/src\/(?:[\w-]+\/)*[\w.-]+\.(?:tsx?|css|svg)$/u.test(path)
  )
}

async function snapshot(name: string) {
  // Only workspace sources, manifests and the Science test harness. No dotfiles,
  // credentials, datasets, local recordings, build products or previous installs.
  const paths = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, encoding: 'utf8' },
  ).split('\0')
  for (const path of paths) {
    if (!inWorkspace(path)) continue
    const src = join(root, path)
    if (!existsSync(src)) continue
    const stat = await lstat(src)
    assert(
      stat.isFile() && stat.size <= 2 * 1024 * 1024,
      `Unexpected file in Science snapshot: ${path}`,
    )
    const dst = join(stage, path)
    await mkdir(dirname(dst), { recursive: true })
    if (basename(path) === 'package.json') {
      const pkg: unknown = JSON.parse(await readFile(src, 'utf8'))
      assert(record(pkg))
      const deps = pkg['dependencies']
      if (record(deps) && typeof deps['purejsimage'] === 'string') {
        deps['purejsimage'] = `file:${relative(dirname(dst), join(stage, name))}`
        consumers.push(dirname(dst))
        await writeFile(dst, JSON.stringify(pkg, null, 2))
        continue
      }
    }
    await copyFile(src, dst)
  }
  assert.deepEqual(consumers.map((path) => basename(path)).sort(), [
    'imaging',
    'materials-analysis',
    'workspace',
  ])
}

function pnpm(...args: string[]) {
  execFileSync('corepack', ['pnpm', ...args], {
    cwd: stage,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(args.includes('playwright') ? { CI: '1' } : {}),
      WRANGLER_SEND_METRICS: 'false',
      TURBO_TELEMETRY_DISABLED: '1',
    },
  })
}

try {
  console.log(`Temporary Science checkout: ${stage}`)
  const packed = await pack()
  await snapshot(packed.name)
  const imaging = join(stage, 'packages/imaging/src')
  await writeFile(
    join(imaging, 'package-version.ts'),
    `export const PUREJSIMAGE_PACKAGE_VERSION = ${JSON.stringify(packed.version)} as const\n`,
  )
  await copyFile(
    join(root, 'packages/imaging/local/registered-worker.ts'),
    join(imaging, 'registered-worker.ts'),
  )
  await writeFile(
    join(imaging, 'registered-support.ts'),
    `export const registeredAvailable = true
export const runRegistered: import('./registered-handler.js').RegisteredHandler = async (...args) =>
  (await import('./registered-worker.js')).measure(...args)
`,
  )
  // Keep the small licensed Science samples with their provenance.
  const bundled = execFileSync('git', ['ls-files', '-z', 'apps/science/public/examples/real'], {
    cwd: root,
    encoding: 'utf8',
  })
  for (const file of bundled.split('\0')) {
    if (!file) continue
    const src = join(root, file)
    const stat = await lstat(src)
    assert(stat.isFile() && stat.size <= 4 * 1024 * 1024)
    await mkdir(dirname(join(stage, file)), { recursive: true })
    await copyFile(src, join(stage, file))
  }
  // A temp directory can be on a different filesystem and have an empty pnpm store.
  const store = execFileSync('corepack', ['pnpm', 'store', 'path'], {
    cwd: root,
    encoding: 'utf8',
  }).trim()
  pnpm('install', '--store-dir', dirname(store), '--no-frozen-lockfile', '--offline')
  assert(
    (await readFile(join(stage, 'pnpm-lock.yaml'), 'utf8')).includes(packed.integrity),
    'Packed integrity missing from local lock',
  )
  // The generated request is bound by the installed tarball too.
  const controls = join(stage, 'controls')
  const exampleDir = dirname(imaging)
  for (const file of ['prepare.ts', 'sample.ts'])
    await copyFile(join(examples, file), join(exampleDir, file))
  execFileSync(node, ['prepare.ts', controls], { cwd: exampleDir, env, stdio: 'inherit' })
  const target = join(stage, 'apps/science/public/registered-control')
  await mkdir(target)
  for (const file of ['image.gsf', 'map.spd', 'field.ipr', 'map.spc', 'request.json'])
    await copyFile(join(controls, 'A', file), join(target, file))
  const entries = new Set<string>()
  for (const consumer of consumers) {
    const probe = join(consumer, 'check-registered.ts')
    await copyFile(join(root, 'packages/imaging/local/check-registered.ts'), probe)
    const entry = execFileSync(
      process.execPath,
      [probe, controls, basename(consumer) === 'imaging' ? 'reference' : 'compare'],
      {
        cwd: consumer,
        encoding: 'utf8',
      },
    ).trim()
    entries.add(entry)
    console.log(`${basename(consumer)}: 704 + 44 native counts, ${entry}`)
  }
  assert.equal(entries.size, 1, 'Workspace consumers resolved different packages')
  if (action === 'test') {
    const tests = join(stage, 'apps-e2e/science/tests')
    await mkdir(tests, { recursive: true })
    await copyFile(
      join(root, 'apps-e2e/science/local/registered-local.spec.ts'),
      join(tests, 'registered-local.spec.ts'),
    )
    pnpm(
      'exec',
      'turbo',
      'run',
      'typecheck',
      '--filter=@pji-workbench/science...',
      '--filter=@pji-workbench/science-e2e',
      '--concurrency=3',
    )
    pnpm(
      'exec',
      'playwright',
      'test',
      'registered-local.spec.ts',
      '--project=chromium',
      '--workers=1',
      '--retries=0',
      '--reporter=list',
    )
  } else {
    console.log('Open http://127.0.0.1:5197/ and choose the linked EDS example.')
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        'corepack',
        [
          'pnpm',
          '--filter',
          '@pji-workbench/science',
          'exec',
          'vite',
          '--host',
          '127.0.0.1',
          '--port',
          '5197',
          '--strictPort',
        ],
        {
          cwd: stage,
          stdio: 'inherit',
          env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
        },
      )
      const stop = () => {
        child.kill('SIGINT')
      }
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
      child.once('error', reject)
      child.once('exit', (code, signal) => {
        process.off('SIGINT', stop)
        process.off('SIGTERM', stop)
        if (code === 0 || code === 130 || signal === 'SIGINT' || signal === 'SIGTERM') resolve()
        else reject(new Error('Unable to start Science. Check port 5197 and the messages above.'))
      })
    })
  }
} finally {
  if (!keep) await rm(stage, { recursive: true, force: true, maxRetries: 3 })
}
