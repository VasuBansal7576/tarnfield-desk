/** Intended for a local built Worker. Uses two disposable, anonymous simulated desks. */
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { mkdirSync, writeFileSync } from 'node:fs'
const base = process.argv[2] || 'http://127.0.0.1:8791'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Run against a local Worker only.')
const endpoint = base + '/api/desk'
async function open() {
  const r = await fetch(endpoint)
  const cookie = r.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  const data = await r.json()
  assert.equal(data.items.length, 12)
  return { cookie, data }
}
async function send(visitor, op, code = 200) {
  const { data, cookie } = visitor
  const r = await fetch(endpoint, {
    method: 'POST',
    body: JSON.stringify({ run: data.run, role: data.role, ...op }),
    headers: { 'Content-Type': 'application/json', 'X-Tarnfield': 'desk', cookie },
  })
  const out = await r.json()
  assert.equal(r.status, code, out.error || op.op + ' failed')
  if (code === 200) visitor.data = out
  return out
}
const a = await open(),
  b = await open()
assert.notEqual(a.data.run, b.data.run)
const file = (visitor, q) =>
  fetch(base + '/api/file?' + new URLSearchParams(q), { headers: { cookie: visitor.cookie } })
const sample = await send(a, { op: 'new', input: { sample: 'T01' } })
const id = sample.selected
const selected = () => a.data.items.find((i) => i.id === id)
assert.equal(selected().analysis.problems[0].code, 'conflict')
assert.equal((await file(b, { id, mail: 1 })).status, 404)
const attempted = {
  op: 'act',
  id,
  rev: 1,
  action: { type: 'send', body: selected().analysis.draft, approve: true },
}
await send(a, { ...attempted, role: 'underwriter' }, 409)
await send(a, attempted)
await send(a, attempted, 409)
await send(a, { op: 'reply', id, rev: 2, input: { sample: 'T01a' } })
assert.equal(selected().analysis.amount, null)
const docs = selected().files.filter((f) => f.application)
const apply = (action, code = 200) => send(a, { op: 'act', id, rev: selected().rev, action }, code)
await apply({
  type: 'select',
  pairs: [{ old: docs[0].id, current: docs[1].id }],
  reason: 'The broker has replaced the original application.',
})
const handoff = {
  type: 'handoff',
  approve: true,
  value: 12000000,
  line: 'M2.3',
  reading: 'same',
  note: 'Reconciled both files after the correction.',
}
await apply({ ...handoff, value: 9000000 }, 422)
await apply(handoff)
const decision = {
  type: 'decision',
  action: 'quote',
  approve: true,
  reason: 'Reviewed both sites and the five-year claims report.',
}
await apply(decision, 403)
await send(a, { op: 'role', target: 'underwriter' })
await apply(decision, 403)
await apply({
  ...decision,
  action: 'refer',
  to: 'senior',
  reason: 'The corrected value exceeds my ten million authority.',
})
await send(a, { op: 'role', target: 'senior' })
await apply(decision)
assert.equal(selected().stage, 'quoted')
const zip = await file(a, { id, audit: 'zip' })
assert.equal(zip.status, 200)
const archive = new Uint8Array(await zip.arrayBuffer())
const files = unzipSync(archive)
assert.equal(JSON.parse(new TextDecoder().decode(files['history.json'])).history.length, 7)
assert.ok(files['evidence/M2.eml'].length > 100)
const policy = await file(a, { id, policy: 'json' })
assert.equal(policy.status, 200)
const record = await policy.json()
assert.deepEqual(record, JSON.parse(new TextDecoder().decode(files['policy-record.json'])))
assert.equal(record.totalInsuredValue, 12000000)
assert.equal(record.decision.role, 'senior')
assert.equal(
  record.locations.reduce((amount, site) => amount + site.propertyUSD, 0),
  12000000,
)
assert.equal(record.referralHistory.length, 1)
mkdirSync('work/smoke', { recursive: true })
writeFileSync('work/smoke/sample-audit.zip', archive)
await send(a, { op: 'role', target: 'assistant' })
const edited = {
  op: 'new',
  input: {
    subject: 'Fictional broker test',
    body: 'Please review this new submission.',
    sender: 'test@broker.example',
    files: [],
  },
}
const added = await send(a, edited)
const raw = await file(a, { id: added.selected, mail: 1 })
assert.equal(raw.status, 200)
const bytes = Buffer.from(await raw.arrayBuffer())
await send(a, { op: 'new', input: { raw: bytes.toString('base64') } }, 409)
assert.equal((await file(b, { id: added.selected, mail: 1 })).status, 404)
await send(a, { op: 'reset' })
assert.equal(a.data.items.length, 12)
assert.equal((await file(a, { id, mail: 1 })).status, 404)
console.log(
  'PASS · session isolation, revisions, original mail, value conflict, role and quote limits, referral, archive, R2, duplicate and reset',
)
