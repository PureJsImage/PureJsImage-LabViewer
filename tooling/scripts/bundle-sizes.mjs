import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

const VITE_HASH = /-[A-Za-z0-9_-]{8}(?=\.[A-Za-z0-9]+$)/u

export function logicalAssetName(relativePath) {
  const normalized = relativePath.split(path.sep).join('/')
  const basename = normalized.split('/').at(-1) ?? normalized
  return basename.replace(VITE_HASH, '')
}

export async function collectFiles(directory, predicate) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...(await collectFiles(file, predicate)))
    else if (predicate(entry.name, file)) files.push(file)
  }
  return files
}

/** @returns {readonly [kind: string, gzipBytes: number]} */
function budgetForAsset(logicalName, budgets) {
  if (logicalName.startsWith('language.worker.'))
    return ['lazy language Worker', budgets.languageWorkerGzipBytes]
  // It starts with the first paper or citation. All code of the library comes with the calls.
  if (logicalName.startsWith('evidence-worker-entry.'))
    return ['evidence Worker entry', budgets.evidenceWorkerEntryGzipBytes]
  return ['route chunk', budgets.routeChunkGzipBytes]
}

export async function collectBundleInventory(buildRoot) {
  const files = await collectFiles(buildRoot, (name) => name.endsWith('.js'))
  const counted = new Map()
  const assets = []
  for (const file of files.sort()) {
    const relative = path.relative(process.cwd(), file).split(path.sep).join('/')
    const logicalName = logicalAssetName(relative)
    const gzipBytes = gzipSync(await readFile(file)).byteLength
    const collision = counted.get(logicalName) ?? 0
    counted.set(logicalName, collision + 1)
    assets.push({
      logicalName: collision === 0 ? logicalName : `${logicalName}#${collision}`,
      source: relative,
      gzipBytes,
    })
  }
  assets.sort(
    (left, right) =>
      left.logicalName.localeCompare(right.logicalName) || left.gzipBytes - right.gzipBytes,
  )
  return { buildRoot: path.relative(process.cwd(), buildRoot).split(path.sep).join('/'), assets }
}

const ASSET_IN_PAGE = /(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/gu
const STATIC_IMPORT = /(?:from|import)\s*["'`]\.\/([^"'`]+\.js)["'`]/gu

/**
 * What a browser fetches before the first screen can be used: the page, its scripts and styles, and
 * the imaging Worker, each with everything that it imports at the start. Pictures do not count, and
 * neither do the parts that come while the page is idle.
 */
export async function firstScreen(buildRoot) {
  const page = await readFile(path.join(buildRoot, 'index.html'), 'utf8')
  const assets = path.join(buildRoot, 'assets')
  const waiting = [...page.matchAll(ASSET_IN_PAGE)].map(([, file]) => path.basename(file))
  for (const name of await readdir(assets))
    if (logicalAssetName(name) === 'imaging-worker-entry.js') waiting.push(name)
  const files = new Set()
  let scriptGzipBytes = 0
  for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
    if (files.has(name)) continue
    files.add(name)
    if (!name.endsWith('.js')) continue
    const code = await readFile(path.join(assets, name))
    scriptGzipBytes += gzipSync(code).byteLength
    for (const [, imported] of code.toString('utf8').matchAll(STATIC_IMPORT)) waiting.push(imported)
  }
  return { requests: 1 + files.size, scriptGzipBytes }
}

/** @returns {string[]} */
export function compareFirstScreen({ requests, scriptGzipBytes }, budgets) {
  const failures = []
  if (requests > budgets.firstScreenRequests)
    failures.push(
      `the first screen needs ${requests} requests and exceeds the limit of ${budgets.firstScreenRequests}`,
    )
  if (scriptGzipBytes > budgets.firstScreenScriptGzipBytes)
    failures.push(
      `the scripts of the first screen are ${scriptGzipBytes} bytes gzip and exceed the ${budgets.firstScreenScriptGzipBytes}-byte budget`,
    )
  return failures
}

function baseLogicalName(logicalName) {
  return logicalName.replace(/#\d+$/u, '')
}

export function compareBundleInventory(inventory, budgets, options = {}) {
  const failures = []
  if (inventory.assets.length === 0) {
    failures.push(`No JavaScript build output found under ${inventory.buildRoot}`)
    return failures
  }

  const actualNames = new Set(inventory.assets.map((asset) => baseLogicalName(asset.logicalName)))
  for (const logicalName of options.requiredLogicalNames ?? []) {
    if (!actualNames.has(logicalName)) {
      failures.push(`${inventory.buildRoot} is missing required chunk ${logicalName}`)
    }
  }

  for (const asset of inventory.assets) {
    const [kind, budget] = budgetForAsset(asset.logicalName, budgets)
    if (asset.gzipBytes > budget) {
      failures.push(
        `${asset.logicalName} is ${asset.gzipBytes} bytes gzip and exceeds the ${budget}-byte ${kind} budget`,
      )
    }
  }
  return failures
}
