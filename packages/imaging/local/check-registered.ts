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
const session = await openRegisteredFiles('edax', sample('map.spd'), {
  image: sample('image.gsf'),
  spc: sample('map.spc'),
  ipr: sample('field.ipr'),
})
try {
  const request: unknown = JSON.parse(await readFile(sample('request.json'), 'utf8'))
  const plan = await session.plan(request)
  const result = await session.run(plan, { embedSubset: true })
  assert.deepEqual([...result.arrays.spectrum], [704, 44])
  const { files } = await createRegisteredBundle(result)
  const zip = writeMeasurementZip(files)
  const verified = await verifyRegisteredMeasurement(readMeasurementZip(zip), { mode: 'subset' })
  assert(verified.verified)
  if (process.argv[3] === 'reference') await writeFile(join(controls, 'expected.zip'), zip)
  console.log(import.meta.resolve('purejsimage/analysis/measurements/registered'))
} finally {
  await session.close()
}
