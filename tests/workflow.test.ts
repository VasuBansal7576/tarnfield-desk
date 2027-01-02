import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { act, openSubmission, receive, validateTrail } from '../server/workflow'
import { type Snapshot, type Role, GUIDE } from '../domain/model'
const data = (s: string) => new Uint8Array(readFileSync('public/samples/' + s + '.eml'))
const open = (s: string) => openSubmission(data(s), 'TF-DEMO', 1, s)
const decide = (action: string, extra = {}) => ({
  type: 'decision',
  action,
  reason: 'All active forms have been independently reviewed.',
  approve: true,
  ...extra,
})
const hand = (value: number, line = 'M1.3') => ({
  type: 'handoff',
  line,
  reading: 'same',
  approve: true,
  value,
  note: 'Checked against the original email.',
})
const next = (s: Snapshot, a: unknown, role: Role = 'assistant') => act(s, a, role, s.state.updated + 1)
for (const [reply, value, owner] of [
  ['T01a', 12000000, 'senior'],
  ['T01b', 9000000, 'underwriter'],
] as const) {
  test('Resolve ' + reply + ' from a real broker reply through the policy record', async () => {
    const history = [await open('T01')]
    const latest = () => history.at(-1)!
    const apply = async (a: unknown, by: Role = 'assistant') => history.push(await next(latest(), a, by))
    const initial = latest().state
    assert.equal(initial.analysis.amount, null)
    assert.equal(initial.analysis.minimum, null)
    assert.equal(initial.analysis.problems[0].code, 'conflict')
    assert.match(initial.analysis.draft, /\$12,000,000/)
    assert.match(initial.analysis.draft, /\$9,000,000/)
    await assert.rejects(next(latest(), hand(value)))
    await apply({ type: 'draft', body: initial.analysis.draft })
    await apply({ type: 'send', body: initial.analysis.draft, approve: true })
    await assert.rejects(next(latest(), { type: 'send', body: initial.analysis.draft, approve: true }))
    history.push(await receive(latest(), data(reply), 'assistant', 5, reply))
    const files = latest().state.files
    assert.equal(latest().state.analysis.amount, null)
    const replacement = files.at(-1)!
    const previous = files.find((f) => f.kind === replacement.kind)!
    await apply({
      type: 'select',
      pairs: [{ old: previous.id, current: replacement.id }],
      reason: 'Confirmed the corrected document in the latest broker reply.',
    })
    assert.equal(latest().state.analysis.amount, value)
    assert.equal(latest().state.analysis.minimum, owner)
    assert.equal(latest().state.files.length, 4)
    await assert.rejects(next(latest(), hand(value, 'M1.3')))
    await assert.rejects(next(latest(), hand(value + 1, 'M2.3')))
    await apply(hand(value, 'M2.3'))
    await assert.rejects(next(latest(), decide('quote'), 'assistant'))
    await assert.rejects(next(latest(), decide('quote'), 'auditor'))
    await assert.rejects(next(latest(), decide('quote', { reason: '' }), 'underwriter'))
    if (owner === 'senior') {
      await assert.rejects(next(latest(), decide('quote'), 'underwriter'))
      await apply(decide('refer', { to: 'senior' }), 'underwriter')
    }
    await apply(decide('quote'), owner)
    assert.equal(latest().state.stage, 'quoted')
    assert.match(latest().state.decisions.at(-1)!.receipt!, /^PAS-/)
    assert(await validateTrail(history))
    assert(await validateTrail(JSON.parse(JSON.stringify(history))))
    await assert.rejects(next(latest(), decide('decline'), owner))
    const tamper = structuredClone(history)
    tamper[1].state.messages[0].body = 'Amended'
    assert.equal(await validateTrail(tamper), false)
  })
}
test('All original thresholds, missing fields, guide and date checks', async () => {
  const expected = [
    [null, 'conflict'],
    [10000000, 'underwriter'],
    [10000001, 'senior'],
    [50000000, 'senior'],
    [50000001, 'chief'],
    [30000000, 'senior'],
    [2000000, 'industry'],
    [4000000, 'underwriter'],
    [null, 'stale_history'],
    [null, 'short_history'],
    [null, 'missing_history'],
    [null, 'missing_construction'],
    [2000000, 'construction'],
    [2000000, 'state'],
    [null, 'missing_history,missing_construction'],
    [9600000, 'underwriter'],
    [7500000, 'underwriter'],
    [null, 'missing_location_value'],
  ] as const
  for (const [i, [value, kind]] of expected.entries()) {
    const k = 'T' + String(i + 1).padStart(2, '0'),
      s = (await open(k)).state
    const a = s.analysis
    assert.ok(s.messages[0].body.includes('Hi team'))
    assert.equal(a.amount, value, k)
    const flags = a.problems.concat(a.exceptions).map((i) => i.code)
    assert.deepEqual(
      [...new Set(flags)].sort(),
      ['underwriter', 'senior', 'chief'].includes(kind) ? [] : kind.split(',').sort(),
      k,
    )
    if (value === null) assert.equal(a.minimum, null)
    else if (!flags.length) assert.equal(a.minimum, kind)
  }
})
test('Chief only above $50m. Final decline can disagree with a recommendation.', async () => {
  const assigned = await next(await open('N03'), hand(50000001))
  await assert.rejects(next(assigned, decide('quote'), 'underwriter'))
  await assert.rejects(next(assigned, decide('refer', { to: 'senior' }), 'underwriter'))
  const chief = await next(assigned, decide('refer', { to: 'chief' }), 'underwriter')
  await assert.rejects(next(chief, decide('quote'), 'senior'))
  const result = await next(chief, decide('decline'), 'chief')
  assert.equal(result.state.stage, 'declined')
  assert.match(result.state.decisions[1].guidance, /chief/)
})
test('Even a small guide exception needs human referral and exception approval', async () => {
  const initial = await open('T07')
  const ua = await next(initial, hand(2000000))
  for (const d of ['quote', 'decline']) await assert.rejects(next(ua, decide(d), 'underwriter'))
  const senior = await next(ua, decide('refer', { to: 'senior' }), 'underwriter')
  await assert.rejects(next(senior, decide('quote'), 'senior'))
  const final = await next(
    senior,
    decide('quote', { exceptionApproval: 'Signed off on a limited manufacturing exposure.' }),
    'senior',
  )
  assert.equal(final.state.stage, 'quoted')
  assert.equal(final.event.guide, GUIDE.version)
})
test('Reply invalidates an existing handoff, a partial response preserves the conflict', async () => {
  const first = await open('A14-1')
  const partial = await receive(first, data('A14-2'), 'assistant', 2, 'A14-2')
  assert(partial.state.analysis.problems.some((p) => p.code === 'conflict'))
  const latest = await receive(partial, data('A14-3'), 'assistant', 3, 'A14-3')
  assert(latest.state.analysis.problems.some((p) => p.code === 'versions'))
  const pairs = latest.state.files
    .filter((f) => f.mail === 3)
    .map((f) => ({
      old: latest.state.files.find((v) => v.mail === 1 && v.kind === f.kind)!.id,
      current: f.id,
    }))
  const selected = await next(latest, {
    type: 'select',
    pairs,
    reason: 'Broker explicitly corrected both documents, same filenames.',
  })
  assert.equal(selected.state.analysis.amount, null)
  const reviewed = await next(selected, {
    type: 'scope',
    line: 'M3.1',
    reason: 'Confirmed West Basin inclusion in the written reply.',
    approve: true,
  })
  assert.equal(reviewed.state.analysis.amount, 10280000)
  await assert.rejects(receive(reviewed, data('A14-1'), 'assistant', 4))
  await assert.rejects(receive(reviewed, data('C41-2'), 'assistant', 4))
  const separate = await open('M11A-1')
  await assert.rejects(next(separate, hand(50000000, 'M1.1')), /highlighted line/)
  const uw = await next(separate, {
    ...hand(50000000, 'M1.1'),
    mailReview: {
      lines: ['M1.1'],
      reason: 'The April change applied to the prior term. Snow Road is in the new schedule for February 1.',
    },
  })
  const stop = await receive(uw, data('M11A-2'), 'assistant', 6)
  assert.equal(stop.state.verification, undefined)
  const neutral = await receive(stop, data('M11A-3'), 'assistant', 7)
  assert.equal(neutral.state.analysis.amount, null)
  await assert.rejects(
    next(neutral, {
      type: 'scope',
      line: 'M3.1',
      approve: true,
      reason: 'Attempt to clear without a broker release.',
    }),
  )
})
