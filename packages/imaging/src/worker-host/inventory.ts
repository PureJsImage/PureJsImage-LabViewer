import {
  assertJsonValue,
  type InventoryGroup,
  type InventoryPlane,
  type InventoryReview,
  isRecord,
  type ReaderDescriptor,
  RPC_LIMITS,
  type StructuredCloneBlob,
} from '@pji-workbench/contracts'
import { normalizeScientificRelativeName } from 'purejsimage/scientific'
import { requiresLocalFolder } from '../local-files.js'

function invalid(): never {
  throw new Error('Invalid inventory. Choose a version 1 JSON file from PureJsImage scan.')
}

function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) invalid()
  return value
}

function list(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) invalid()
  return value
}

function text(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || /[\p{Cc}\p{Bidi_Control}]/u.test(value))
    invalid()
  return value
}

function count(value: unknown, minimum = 0) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) invalid()
  return value
}

function relative(value: unknown) {
  const path = text(value)
  if (path.length > 1024 || path.includes(':') || path !== normalizeScientificRelativeName(path))
    invalid()
  return path
}

function channel(value: unknown) {
  const part = record(value)
  return {
    kind: text(part['kind']),
    ...(part['unit'] === undefined ? {} : { unit: text(part['unit']) }),
  }
}

function axis(value: unknown): InventoryPlane['axes'][number] {
  const a = record(value)
  const c = record(a['coordinates'])
  const type = c['type']
  const { origin, step, first, last } = c
  const coordinates =
    type === 'linear' && typeof origin === 'number' && typeof step === 'number'
      ? ({ type, origin, step } as const)
      : type === 'lookup' && typeof first === 'number' && typeof last === 'number'
        ? ({ type, first, last } as const)
        : type === 'index' || type === 'labels'
          ? ({ type } as const)
          : invalid()
  return {
    ...channel(a),
    id: text(a['id']),
    length: count(a['length'], 1),
    coordinates,
    calibration: list(a['calibration'] ?? []).map(text),
  }
}

function planes(datasets: readonly unknown[], total: number): InventoryPlane[] {
  if (datasets.length > total || datasets.length > 8) invalid()
  const result: InventoryPlane[] = []
  for (const [index, item] of datasets.entries()) {
    const data = record(item)
    if (data['index'] !== index) invalid()
    const operations = list(data['operations']).map(text)
    if (
      !operations.includes('extract') ||
      data['omitted'] ||
      data['width'] === undefined ||
      data['height'] === undefined
    )
      continue
    const axes = list(data['axes']).map(axis)
    const components = list(data['components']).map(channel)
    const width = count(data['width'], 1)
    const height = count(data['height'], 1)
    if (
      !components.length ||
      components.length > 16 ||
      axes.length > 16 ||
      new Set(axes.map((a) => a.id)).size !== axes.length
    )
      invalid()
    if (
      !axes.some((a) => a.id === 'x' && a.length === width) ||
      !axes.some((a) => a.id === 'y' && a.length === height)
    )
      continue
    result.push({
      index,
      ...(data['id'] === undefined ? {} : { id: text(data['id']) }),
      width,
      height,
      axes,
      components,
      sampleType: text(data['sampleType']),
    })
  }
  return result
}

const problems = new Map([
  [
    'missing-companion',
    'A companion is missing. Add it beside the primary file and scan both again.',
  ],
  [
    'ambiguous',
    'Several files or readers could match. Choose the intended files under Supported formats.',
  ],
  ['recognized', 'Only the signature matched. Choose a reader under Supported formats.'],
  ['unsupported', 'No supported interpretation. Check the original format.'],
  ['partial', 'Incomplete description. Review the reader and required companions.'],
  ['limit-exceeded', 'This input exceeded the scan limits. Try a smaller selection.'],
  ['malformed', 'The file appears incomplete or damaged. Check the original.'],
  ['unreadable', 'The scanner could not read this file. Check access and scan again.'],
])

const primaryRoles = new Set(['primary', 'header', 'index', 'store-metadata'])
const otherRoles = new Set(['data', 'ibd', 'world', 'projection', 'store-member', 'companion'])

/** Discard all products, measurements, paths to outputs and free-form metadata. */
export async function reviewInventory(
  blob: StructuredCloneBlob,
  readers: readonly ReaderDescriptor[],
  signal: AbortSignal,
): Promise<InventoryReview> {
  if (blob.size > RPC_LIMITS.maxInventoryBytes) invalid()
  const bytes = await blob.arrayBuffer()
  signal.throwIfAborted()
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    invalid()
  }
  assertJsonValue(value, 'Inventory')
  const root = record(value)
  if (root['kind'] !== 'purejsimage-inventory' || root['schemaVersion'] !== 1) invalid()
  const summary = record(root['summary'])
  const names = new Set<string>()
  let verified = 0,
    open = 0,
    datasets = 0
  const groups = list(root['entries']).map((item): InventoryGroup => {
    const entry = record(item)
    const primary = relative(entry['primary'])
    const members = list(entry['members']).map((raw, i) => {
      const member = record(raw)
      const path = relative(member['path'])
      const role = text(member['role'])
      const sha256 = member['sha256']
      if (names.has(path) || !(i === 0 ? primaryRoles : otherRoles).has(role)) invalid()
      names.add(path)
      if (sha256 !== undefined) {
        if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(sha256)) invalid()
        verified++
      }
      return {
        path,
        role,
        byteLength: count(member['byteLength']),
        ...(sha256 === undefined ? {} : { sha256 }),
      }
    })
    if (members[0]?.path !== primary) invalid()
    const datasetCount = count(entry['datasetCount'])
    datasets += datasetCount
    const supplied = entry['reader'] === undefined ? undefined : record(entry['reader'])
    const reader = supplied && { id: text(supplied['id']), version: text(supplied['version']) }
    const current = readers.find((candidate) => candidate.id === reader?.id)
    const status = text(entry['status'])
    const available = planes(list(entry['datasets']), datasetCount)
    let reason = problems.get(status)
    if (status === 'open') {
      if (
        entry['code'] !== 'METADATA_OPEN' ||
        entry['verified'] !== 'metadata' ||
        !reader ||
        !datasetCount
      )
        invalid()
      open++
      const folder = primary.slice(0, primary.lastIndexOf('/') + 1)
      if (!current || current.version !== reader.version)
        reason = 'This reader or version is unavailable. Try Supported formats.'
      else if (
        requiresLocalFolder(current.id) ||
        current.id === 'purejsimage/ome-zarr' ||
        members.some((m) => m.path.slice(0, m.path.lastIndexOf('/') + 1) !== folder)
      )
        reason = 'Open this folder through its reader under Supported formats.'
      else if (!available.length)
        reason = 'Use Supported formats to open this input without a native X/Y plane.'
      else if (members.some((m) => !m.sha256))
        reason = 'A full checksum is missing. Scan with --strict or open manually.'
      else if (
        members.reduce((sum, m) => sum + m.byteLength, 0) > RPC_LIMITS.maxInventoryVerificationBytes
      )
        reason = 'This group exceeds the 128 MiB verification limit. Open it manually.'
    } else if (
      !reason ||
      !/^[A-Z_]+$/u.test(text(entry['code'])) ||
      !['none', 'signature', 'header', 'metadata'].includes(text(entry['verified']))
    )
      invalid()
    return {
      primary,
      members,
      datasetCount,
      planes: available,
      format:
        current?.format ??
        (entry['format'] === undefined ? 'Unknown format' : text(entry['format'])),
      ...(reader ? { reader } : {}),
      ...(reason ? { reason } : {}),
    }
  })
  const files = count(summary['files'])
  const excluded = list(root['skipped'])
  for (const raw of excluded) {
    const item = record(raw)
    if (
      names.has(relative(item['path'])) ||
      !['symlink', 'special', 'hidden', 'unreadable', 'depth', 'invalid-name'].includes(
        text(item['reason']),
      )
    )
      invalid()
  }
  const skipped = excluded.length
  if (
    files > RPC_LIMITS.maxItems ||
    files < names.size ||
    files > names.size + skipped ||
    summary['groups'] !== groups.length ||
    summary['datasets'] !== datasets ||
    summary['skipped'] !== skipped ||
    summary['verifiedFiles'] !== verified ||
    summary['open'] !== open ||
    summary['attention'] !== groups.length - open
  )
    invalid()
  return { groups, files, skipped }
}
