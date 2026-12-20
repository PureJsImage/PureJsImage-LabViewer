import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openRegisteredFiles } from 'purejsimage/analysis/measurements/node'
import {
  createRegisteredBundle,
  readMeasurementZip,
  verifyRegisteredMeasurement,
  writeMeasurementZip,
} from 'purejsimage/analysis/measurements/registered'

export async function registeredReference(controls: string, maxWorkingBytes?: number) {
  const sample = (name: string) => join(controls, name)
  const paths = {
    image: sample('image.gsf'),
    spc: sample('map.spc'),
    ipr: sample('field.ipr'),
  }
  const request: unknown = JSON.parse(await readFile(sample('request.json'), 'utf8'))

  const session = await openRegisteredFiles(
    'edax',
    sample('map.spd'),
    paths,
    maxWorkingBytes === undefined ? {} : { limits: { maxWorkingBytes } },
  )
  try {
    const plan = await session.plan(request)
    if (maxWorkingBytes !== undefined) assert.equal(plan.limits.maxWorkingBytes, maxWorkingBytes)
    const result = await session.run(plan, { embedSubset: true })
    assert.deepEqual([...result.arrays.spectrum], [704, 44])
    const { files } = await createRegisteredBundle(result)
    const zip = writeMeasurementZip(files)
    const verified = await verifyRegisteredMeasurement(readMeasurementZip(zip), { mode: 'subset' })
    assert(verified.verified)
    return zip
  } finally {
    await session.close()
  }
}
