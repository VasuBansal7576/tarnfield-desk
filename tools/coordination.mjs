/** Multi-role integration test against a disposable local workspace. Never delivers mail. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
const base = process.argv[2] ?? 'http://127.0.0.1:8835'
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const output = 'work/smoke/v5/'
mkdirSync(output, { recursive: true })
const endpoint = base + '/api/desk'
const local = async (url, options = {}) => {
  try {
    const reply = await fetch(url, { ...options, signal: AbortSignal.timeout(7000) })
    const bytes = await reply.arrayBuffer()
    return new Response(bytes, { status: reply.status, headers: reply.headers })
  } catch (e) {
    throw new Error('Local request failed at ' + (options.method ?? 'GET') + ' ' + url, { cause: e })
  }
}
const session = async () => {
  const r = await local(endpoint)
  const cookie = r.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  const desk = await r.json()
  const request = async (role = '', op) =>
    local(endpoint + (role ? '?seat=' + role : ''), {
      method: op ? 'POST' : 'GET',
      headers: { cookie, 'X-Tarnfield': 'desk', 'Content-Type': 'application/json' },
      body: op && JSON.stringify({ run: desk.run, role: role || 'assistant', ...op }),
    })
  const submit = async (role, op, expected = 200) => {
    const r = await request(role, op)
    const data = await r.json()
    assert.equal(r.status, expected, data.error || 'Unexpected status')
    return data
  }
  const view = async (role) => {
    const r = await submit(role)
    assert.equal(r.role, role)
    assert.equal(r.run, desk.run)
    return r
  }
  const get = (query, api = 'file') =>
    local(base + '/api/' + api + '?' + new URLSearchParams(query), { headers: { cookie } })
  return { view, submit, request, get, desk }
}
const a = await session(),
  b = await session()
await Promise.all(['assistant', 'underwriter', 'auditor', 'senior'].map(a.view))
assert.equal((await local(endpoint + '?seat=underwriter')).status, 401)
await a.submit('underwriter', { op: 'role', target: 'chief' }, 403)
await a.submit('underwriter', { op: 'reset' }, 403)
const id = 'TF-1040'
const find = (desk, i = id) => desk.items.find((x) => x.id === i)
const decide = (id, rev, action, extra = {}) => ({
  op: 'act',
  id,
  rev,
  action: {
    type: 'decision',
    action,
    approve: true,
    reason: 'Verified the corrected current forms and the complete loss record.',
    ...extra,
  },
})
const withdraw = await a.get({ id, rev: 3, transfers: 'view' })
assert.equal(withdraw.status, 200)
assert.equal((await withdraw.json()).transfers.at(-1).payload.kind, 'withdraw')
const before = find(a.desk)
const ask = { op: 'act', id, rev: 3, action: { type: 'send', body: before.analysis.draft, approve: true } }
await a.submit('auditor', ask, 403)
const same = await Promise.all([a.request('assistant', ask), a.request('', ask)])
assert.deepEqual(same.map((r) => r.status).sort(), [200, 409])
const post = await a.submit('assistant', { op: 'reply', id, rev: 4, input: { sample: 'T02D' } })
assert.equal(find(post).rev, 5)
const preview = await a.get({ review: id, seat: 'assistant', rev: 5 }, 'desk')
const { plan } = await preview.json()
assert.equal(plan.amount, 10500000)
const { basis, pairs, scope, reason, note } = plan
const confirm = {
  op: 'review',
  id,
  rev: 5,
  confirmation: { basis, pairs, scope, reason, note, line: plan.line.id, value: plan.amount, approve: true },
}
await a.submit('assistant', { ...confirm, confirmation: { ...confirm.confirmation, value: 10000000 } }, 422)
assert.equal(find(await a.view('underwriter')).rev, 5)
const race = await Promise.all([a.request('assistant', confirm), a.request('', confirm)])
assert.deepEqual(race.map((r) => r.status).sort(), [200, 409])
const active = await a.view('underwriter')
const h = find(active)
assert.equal(h.rev, 8)
assert.equal(h.verification.value, 10500000)
assert.equal(h.owner, 'underwriter')
assert.equal((await a.get({ id, rev: 5, transfers: 'view' })).status, 409)
assert.equal(find(await b.view('underwriter')).rev, 3)
await a.submit('underwriter', decide(id, 8, 'quote'), 403)
await a.submit('senior', decide(id, 8, 'quote'), 403)
await a.submit(
  'underwriter',
  decide(id, 8, 'refer', {
    to: 'senior',
    reason: 'The $10,500,000 total exceeds my $10,000,000 quote authority.',
  }),
)
const approved = await a.submit('senior', decide(id, 9, 'quote'))
const receipt = find(approved).decisions.at(-1).receipt
const notify = { op: 'act', id, rev: 10, action: { type: 'notify', receipt, approve: true, note: '' } }
await a.submit('underwriter', notify, 403)
const announcement = await a.get({ id, rev: 10, policy: 'json' })
assert.equal((await announcement.json()).reference, receipt)
const corrected = await a.submit('assistant', {
  op: 'reply',
  id,
  rev: 10,
  input: {
    body: 'The board has withdrawn this application. Please do not quote or contact us again.',
    subject: 'RE: Revised appraisal',
    sender: find(approved).messages.at(-1).sender,
    files: [],
  },
})
assert.equal(find(corrected).verification, undefined)
await a.submit('senior', notify, 409)
await a.submit('senior', { ...notify, rev: 11 }, 403)
await a.submit('assistant', { ...notify, rev: 11 }, 403)
assert.equal((await a.get({ id, policy: 'json' })).status, 409)
const exportPack = async (id, filename) => {
  const r = await a.get({ id, audit: 'zip' })
  assert.equal(r.status, 200)
  const archive = new Uint8Array(await r.arrayBuffer())
  writeFileSync(output + filename + '-audit.zip', archive)
  const files = unzipSync(archive)
  const json = (name) => JSON.parse(strFromU8(files[name + '.json']))
  return {
    files,
    html: strFromU8(files['case.html']),
    deliveries: json('transfers').map((x) => x.payload),
    history: json('history').history,
  }
}
const blocked = await exportPack(id, 'withdrawn')
assert.equal(blocked.files['policy-record.json'], undefined)
assert.equal(blocked.files['decision-brief.json'], undefined)
assert.equal(blocked.history.length, 11)
assert.match(blocked.html, /Withdrawn later/)
assert.deepEqual(
  blocked.deliveries.map((x) => x.kind),
  ['prefill', 'withdraw', 'request', 'prefill', 'refer', 'decision', 'withdraw'],
)
assert.equal(blocked.deliveries.at(-1).replaces, receipt)
assert.equal(blocked.deliveries.at(-1).fields.usable, false)
assert.equal(blocked.deliveries.at(-1).fields.totalInsuredValue, undefined)
console.log(
  'PASS · two simultaneous requests and two simultaneous reviews each leave one complete set of changes',
)
console.log(
  'PASS · withdrawn decision cannot create a response, policy export or current brief. Audit retains the reason and withdrawal.',
)
const key = (await a.submit('', { op: 'new', input: { sample: 'J01' } })).selected
assert.equal((await b.get({ id: key, transfers: 'view' })).status, 404)
const action = (role, rev, action) => a.submit(role, { op: 'act', id: key, rev, action })
await action('assistant', 1, {
  type: 'handoff',
  value: 9800000,
  line: 'M1.3',
  reading: 'same',
  note: 'Checked the original three rows and application.',
  approve: true,
})
const reply = (rev, sample) => a.submit('assistant', { op: 'reply', id: key, rev, input: { sample } })
const late = await reply(2, 'J01C')
await action('assistant', 3, { type: 'send', body: find(late, key).analysis.draft, approve: true })
await reply(4, 'J01D')
const jun = (await (await a.get({ review: key, rev: 5 }, 'desk')).json()).plan
const verified = await a.submit('assistant', {
  op: 'review',
  id: key,
  rev: 5,
  confirmation: {
    basis: jun.basis,
    pairs: jun.pairs,
    scope: jun.scope,
    reason: jun.reason,
    note: jun.note,
    line: jun.line.id,
    value: 9800000,
    approve: true,
  },
})
assert.equal(find(verified, key).rev, 7)
await a.submit('underwriter', decide(key, 7, 'quote'), 422)
await a.submit(
  'underwriter',
  decide(key, 7, 'refer', {
    to: 'senior',
    reason:
      'The written survey identifies wood frame at Birch Avenue. A guide exception requires senior review at any value.',
  }),
)
const review = await a.submit(
  'senior',
  decide(key, 8, 'quote', {
    exceptionApproval:
      'For this synthetic file I accept the wood frame site documented in the corrected schedule.',
  }),
)
const signature = find(review, key).decisions.at(-1).receipt
const completed = { type: 'notify', receipt: signature, approve: true, note: '' }
await action('senior', 9, completed)
await a.submit('senior', { id: key, rev: 9, op: 'act', action: completed }, 409)
const pack = await exportPack(key, 'juniper')
assert.equal(pack.history.length, 10)
assert.ok(pack.history.every((x) => !x.event.staged))
const final = pack.deliveries.at(-2).fields
assert.equal(final.revision, 9)
assert.equal(final.totalInsuredValue, 9800000)
assert.equal(final.liabilityLimit, 3000000)
assert.equal(final.locations.length, 3)
assert.deepEqual(final, JSON.parse(strFromU8(pack.files['policy-record.json'])))
assert.equal(pack.deliveries.at(-1).fields.decisionReceipt, signature)
assert.doesNotMatch(
  JSON.stringify(pack.deliveries.at(-1).fields),
  /wood frame|exception|totalInsuredValue|9800000/i,
)
assert.equal(pack.deliveries.filter((x) => x.destination === 'outbox').length, 2)
const fresh = await a.submit('', { op: 'reset' })
assert.notEqual(fresh.run, a.desk.run)
await a.submit('underwriter', decide(key, 10, 'quote'), 403)
assert.equal((await a.get({ id: key, audit: 'zip' })).status, 404)
assert.equal((await a.request('senior')).status, 200)
await a.submit('senior', decide(key, 10, 'quote'), 409)
console.log(
  'PASS · Juniper changes construction and liability with no TIV change. Separate reviewers approve referral, exception and response. No duplicate response.',
)
console.log(
  'PASS · role views isolated across browser sessions and resets. Juniper audit head',
  pack.history.at(-1).event.digest,
)
