import { unzipSync, strFromU8 } from 'fflate'
import { readFileSync, statSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { sha, type Snapshot } from '../domain/model'
import { policyRecord } from '../domain/policy'
import { unpack, contents } from '../server/mail'
import { validateTrail } from '../server/workflow'

const path = process.argv[2]
if (!path || !path.endsWith('.zip')) throw Error('Usage: npm run verify:audit -- path/to/case-audit.zip')
assert.ok(statSync(path).size < 70_000_000, 'Archive too large')
let size = 0
const entries = unzipSync(new Uint8Array(readFileSync(path)), {
  filter: (t) => {
    size += t.originalSize
    assert.ok(size < 75_000_000)
    return /^(history\.json|policy-record\.json|evidence\/M\d+\.eml)$/.test(t.name)
  },
})
const bundle = JSON.parse(strFromU8(entries['history.json']))
const history: Snapshot[] = bundle.history
assert.equal(bundle.format, 'tarnfield.audit.v1')
assert.equal(await validateTrail(history), true, 'Event chain or snapshot mismatch')
const current = history.at(-1)!.state
assert.equal(current.id, bundle.caseId)
for (const { event, state } of history) {
  assert.equal(event.guide, bundle.guide.version)
  assert.equal(event.actor, event.by === 'intake' ? 'Intake agent' : bundle.people[event.by].name)
  assert.equal(event.recommendation, state.analysis.recommendation)
  for (const m of state.messages) assert.equal(await sha(entries['evidence/M' + m.number + '.eml']), m.hash)
}
for (const m of current.messages) {
  const mail = await unpack(entries['evidence/M' + m.number + '.eml'])
  for (const f of current.files.filter((f) => f.mail === m.number)) {
    const bytes = contents(mail.attachments[f.index].content)
    assert.equal(await sha(bytes), f.id, 'Original attachment mismatch')
  }
}
if (current.decisions.at(-1)?.receipt) {
  const record = JSON.parse(strFromU8(entries['policy-record.json']))
  assert.deepEqual(record, JSON.parse(JSON.stringify(policyRecord(current))))
}
const digest = history.at(-1)!.event.digest
if (process.argv[3]) assert.equal(process.argv[3], digest, 'Head does not match independently saved digest')
console.log(
  'Consistent evidence for',
  current.id,
  '·',
  history.length,
  'revisions ·',
  current.files.length,
  'attachments ·',
  current.messages.length,
  'messages',
)
console.log('Head SHA-256', digest)
console.log(
  'This verifies consistency. Identity and independent timestamp attestation are outside this simulation.',
)
