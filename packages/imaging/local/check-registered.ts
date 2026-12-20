// Executed inside each consumer in the disposable workspace.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openRegisteredFiles } from 'purejsimage/analysis/measurements/node'
import {
  createRegisteredBundle,
  readMeasurementZip,
  verifyRegisteredMeasurement,
  writeMeasurementZip,
} from 'purejsimage/analysis/measurements/registered'

const controls = process.argv[2]
assert(controls)
const sample = (name: string) => join(controls, 'A', name)
const paths = {
  image: sample('image.gsf'),
  spc: sample('map.spc'),
  ipr: sample('field.ipr'),
}
const request: unknown = JSON.parse(await readFile(sample('request.json'), 'utf8'))
async function control(maxWorkingBytes?: number) {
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
const zip = await control()
if (process.argv[3] === 'reference') {
  await writeFile(join(controls, 'expected.zip'), zip)
  await writeFile(join(controls, 'reduced-budget.zip'), await control(8 * 1024 * 1024))
}
console.log(import.meta.resolve('purejsimage/analysis/measurements/registered'))
