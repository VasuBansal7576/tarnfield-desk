/** Intended for a local built Worker. Uses two disposable, anonymous simulated desks. */
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const base = process.argv[2] || 'http://127.0.0.1:8835'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Run against a local Worker only.')
const endpoint = base + '/api/desk'
async function open() {
  const r = await fetch(endpoint)
  const cookie = r.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  const data = await r.json()
  assert.equal(data.items.length, 13)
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
mkdirSync('work/smoke/v5', { recursive: true })
writeFileSync('work/smoke/v5/sample-audit.zip', archive)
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
assert.equal(a.data.items.length, 13)
assert.equal((await file(a, { id, mail: 1 })).status, 404)
console.log(
  'PASS · session isolation, revisions, original mail, value conflict, role and quote limits, referral, archive, R2, duplicate and reset',
)

// A single drop into the mailbox. The first reply precedes its parent, one
// email was already on file and one has no original. The preview is read-only.
const collection = ['E27-2', 'N04R', 'G76-1', 'K87-2', 'N01', 'E27-1', 'N06R']
const batch = {
  op: 'batch',
  files: collection.map((k) => readFileSync('public/samples/' + k + '.eml', 'base64')),
}
const visited = a.data.events.length
const view = (await send(a, batch)).mailbox
assert.equal(view.applied, false)
assert.equal(a.data.items.length, 13)
assert.equal(a.data.events.length, visited)
assert.equal(view.rows.filter((x) => x.route === 'reply').length, 3)
assert.equal(view.rows.filter((x) => x.route === 'new').length, 2)
assert.equal(view.rows.filter((x) => x.route === 'review').length, 1)
assert.equal(view.rows.filter((x) => x.route === 'duplicate').length, 1)
const approved = { ...batch, confirm: view.key }
await send(b, approved, 409)
await send(a, { ...approved, files: batch.files.slice(1) }, 409)
await send(a, { op: 'role', target: 'senior' })
await send(a, batch, 403)
await send(a, { op: 'role', target: 'assistant' })
const saved = (await send(a, approved)).mailbox
assert.equal(saved.applied, true)
assert.equal(saved.rows.filter((x) => x.saved).length, 5)
assert.equal(a.data.items.length, 15)
assert.equal(a.data.events.length, visited + 5)
const linked = saved.rows.find((x) => x.slot === 0).caseId
assert.equal(linked, saved.rows.find((x) => x.slot === 5).caseId)
const linkedState = a.data.items.find((s) => s.id === linked)
assert.equal(linkedState.messages.length, 2)
assert.equal(linkedState.messages[1].parent, linkedState.messages[0].id)
assert.equal((await file(b, { id: linked, mail: 1 })).status, 404)
for (const [i, slot] of [5, 0].entries()) {
  const eml = await file(a, { id: linked, mail: i + 1 })
  assert.equal(eml.status, 200)
  assert.equal(Buffer.from(await eml.arrayBuffer()).toString('base64'), batch.files[slot])
}
await send(a, approved, 409)
const replay = (await send(a, batch)).mailbox
assert.equal(replay.rows.filter((x) => x.route === 'duplicate').length, 6)
assert.equal(replay.rows.filter((x) => x.route === 'review').length, 1)
assert.equal(a.data.events.length, visited + 5)
console.log(
  'PASS · mixed inbox, out-of-order threads, duplicate prevention, unchanged preview and original evidence',
)

// Second workspace starts with an actual verified $10M filing. Four linked
// messages and separate replacement files produce an independently checkable pack.
const packet = b.data.items.find((t) => t.id === 'TF-1040').messages
assert.equal(packet.length, 2)
const fresh = await send(b, { op: 'new', input: { sample: 'T02' } })
const caseId = fresh.selected
const active = () => b.data.items.find((x) => x.id === caseId)
const action = (body, status = 200) =>
  send(b, { op: 'act', id: caseId, rev: active().rev, action: body }, status)
const reply = (sample) => send(b, { op: 'reply', id: caseId, rev: active().rev, input: { sample } })
const confirm = async (kind) => {
  const docs = active().files.filter((f) => f.kind === kind)
  assert.equal(docs.length, 2)
  await action({
    type: 'select',
    pairs: [{ old: docs[0].id, current: docs[1].id }],
    reason: 'The broker supplied this revised ' + kind + ' to replace the original version.',
  })
}
await action({
  ...handoff,
  value: 10000000,
  line: 'M1.3',
  reading: 'other',
  note: 'The original application and schedule agree at $10 million.',
})
assert.equal(active().stage, 'underwriting')
await reply('T02C')
assert.ok(active().messages[1].withdrewHandoff)
assert.equal(active().verification, undefined)
assert.equal(active().analysis.amount, null)
assert.equal(active().analysis.minimum, null)
await action({ ...handoff, value: 10000000, line: 'M2.1' }, 422)
await action({ type: 'send', approve: true, body: active().analysis.draft })
assert.equal(active().sent[0].questions.length, 2)
await reply('T02S')
await confirm('schedule')
assert.ok(active().analysis.draftReviewOn)
assert.doesNotMatch(active().analysis.draft, /revised location schedule|claims history/i)
await action({ type: 'send', approve: true, body: active().analysis.draft }, 422)
await reply('T02A')
await confirm('application')
await action({
  type: 'scope',
  approve: true,
  line: 'M4.1',
  reason: 'The corrected schedule and application reflect the broker’s new figure for Loom Way.',
})
assert.equal(active().analysis.minimum, 'senior')
await action({ ...handoff, line: 'M4.1', value: 10000000 }, 422)
await action({
  ...handoff,
  line: 'M4.1',
  value: 10500000,
  note: 'The revised schedule puts Loom Way at $6,750,000. The total now requires senior authority.',
})
await send(b, { op: 'role', target: 'underwriter' })
await action(decision, 403)
await action({
  ...decision,
  action: 'refer',
  to: 'senior',
  reason: 'The revised $10,500,000 exceeds my quote authority of $10 million.',
})
await send(b, { op: 'role', target: 'senior' })
await action({
  ...decision,
  reason: 'Both corrected forms support $10.5M. Claims history and reviewed construction meet the guide.',
})
assert.equal(active().stage, 'quoted')
assert.equal(active().rev, 12)
const proof = await file(b, { id: caseId, audit: 'zip' })
assert.equal(proof.status, 200)
const pack = new Uint8Array(await proof.arrayBuffer())
const files2 = unzipSync(pack)
const decode = (name) => JSON.parse(new TextDecoder().decode(files2[name]))
const log = decode('history.json').history
const brief = decode('decision-brief.json')
const business = decode('policy-record.json')
assert.deepEqual(brief, business.decisionBrief)
assert.deepEqual(brief, active().verification.brief)
assert.equal(log.length, 12)
assert.equal(log.filter((x) => x.event.staged).length, 0)
assert.equal(business.totalInsuredValue, 10500000)
assert.equal(business.decision.role, 'senior')
assert.equal(business.referralHistory.length, 1)
assert.equal(business.locations[1].propertyUSD, 6750000)
assert.ok(brief.changes.find((t) => t.values.find((v) => v.source.field === 'M2.1')))
assert.equal(Object.keys(files2).filter((k) => k.endsWith('.eml')).length, 4)
writeFileSync('work/smoke/v5/quarry-audit.zip', pack)
console.log(
  'PASS · late correction, separate replacements, early reminder rejected, source-linked senior decision, twelve revisions and four original messages',
)
console.log('Quarry Lane audit digest', log.at(-1).event.digest)
