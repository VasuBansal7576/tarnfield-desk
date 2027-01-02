import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { openSubmission, act, receive, validateTrail } from '../server/workflow'
import { type Snapshot, type Role, type Desk } from '../domain/model'
import { effortSummary } from '../domain/effort'
import { serviceClock, allocation, replyState, capturePacket, summarizeOutcomes } from '../domain/service'
import { firstResponse, firstContact } from '../domain/delivery'
import { ordered, priority } from '../domain/priority'
import { brokerPlan } from '../domain/requests'
import { buildServiceExample } from '../tools/service-example'
import demo from '../server/generated/service-example.json'
import staged from '../server/generated/initial.json'

const base = Date.parse('2026-12-30T13:00:00-05:00'),
  hour = 3600000,
  day = 24 * hour
const file = (code: string) => readFileSync('public/samples/' + code + '.eml')
const begin = (id: string, at = base) => openSubmission(file(id), 'TF-' + id, at, id)
const step = (now: Snapshot, a: unknown, by: Role = now.state.owner, at = now.event.time + 60_000) =>
  act(now, a, by, at)
const add = (now: Snapshot, key: string, at = now.event.time + 60_000) =>
  receive(now, file(key), 'assistant', at, key)
const hand = (now: Snapshot, at = now.event.time + 60_000) =>
  step(
    now,
    {
      type: 'handoff',
      line: 'M1.3',
      reading: 'same',
      approve: true,
      note: 'Reviewed the reconciled schedule.',
      value: now.state.analysis.amount,
    },
    'assistant',
    at,
  )
const decide = (now: Snapshot, action = 'quote') =>
  step(now, {
    type: 'decision',
    action,
    reason: 'I reviewed both locations and the loss report.',
    approve: true,
    ...(action === 'refer' ? { to: 'senior' } : {}),
  })
const answer = (now: Snapshot, at = now.event.time + 60_000) =>
  step(
    now,
    {
      type: 'notify',
      approve: true,
      note: 'Coverage outside this filing is unavailable.',
      receipt: now.state.decisions.at(-1)!.receipt,
    },
    now.state.owner,
    at,
  )
const request = (now: Snapshot) =>
  step(now, { type: 'send', approve: true, body: brokerPlan(now.state, now.state.updated).draft })

test('The same calendar day is Eastern, including weekends and offset changes. No 24-hour grace period.', () => {
  const score = (a: string, b: string) => replyState(Date.parse(a), Date.parse(b), Date.parse(b))
  assert.equal(score('2026-12-30T22:30Z', '2026-12-31T04:45Z'), 'sameDay')
  assert.equal(score('2026-12-31T04:59:59Z', '2026-12-31T05:00Z'), 'late')
  assert.equal(score('2026-03-08T05:15Z', '2026-03-09T03:50Z'), 'sameDay')
  assert.equal(score('2026-11-01T04:15Z', '2026-11-02T04:30Z'), 'sameDay')
  assert.equal(score('2026-12-19T04:59:59Z', '2026-12-21T15:00Z'), 'late')
  assert.equal(replyState(null, null, base), 'unavailable')
  assert.equal(replyState(base, base - 1, base), 'unavailable')
  assert.equal(replyState(base, base + 1, base), 'unavailable')
  assert.equal(replyState(base, null, base), 'due')
  assert.equal(replyState(base, null, base + day), 'overdue')
})
test('The receipt clock survives a referral, returned file, decision and handoff, and waits for broker-facing approval', async () => {
  const packet = await begin('N01')
  const first = await hand(packet)
  const returned = await step(first, { type: 'return', reason: 'Please double check both location values.' })
  const second = await hand(returned, base + 3 * hour)
  const referred = await decide(second, 'refer')
  const unsigned = await decide(referred)
  for (const x of [packet, first, returned, second, referred, unsigned]) {
    assert.equal(priority(x.state, x.state.owner, base + 6 * hour).firstDue, true)
    assert.equal(serviceClock(x.state, base + day).result, 'overdue')
    assert.equal(serviceClock(x.state, base + day).start, base)
    assert.equal(firstResponse(x.state), undefined)
  }
  const record = await answer(unsigned)
  assert.equal(serviceClock(record.state, base + day).result, 'sameDay')
  const late = await answer(unsigned, base + day)
  assert.equal(serviceClock(late.state, base + day).result, 'late')
  assert.equal(priority(late.state, 'senior', base + day).group, 'Closed')
  const incorrect = structuredClone(late.state)
  incorrect.notification!.receipt = 'PAS-OLD'
  assert.equal(firstResponse(incorrect), undefined)
})
test('A request and immediate acknowledgement cannot improve a deadline, including after a retraction or a pause', async () => {
  const first = await begin('T02')
  const approved = await decide(await hand(first))
  const corrected = await add(approved, 'T02C')
  const asked = await request(corrected)
  assert.equal(firstContact(asked.state), asked.event.time)
  assert.equal(firstResponse(asked.state), undefined)
  const delayed = await add(asked, 'T02D', base + day)
  for (const x of [corrected, asked, delayed]) {
    const c = serviceClock(x.state, base + day)
    assert.equal(c.cohort, 'arrival')
    assert.equal(c.result, 'overdue')
    assert.equal(c.start, base)
    assert.equal(priority(x.state, 'assistant', base + day).fitReady, false)
  }
  const paused = await add(approved, 'T02P')
  assert.equal(serviceClock(paused.state, base + day).paused, true)
  assert.equal(priority(paused.state, 'assistant', base + day).firstDue, false)
  assert.equal(serviceClock(paused.state, base + day).result, 'overdue')
  assert.ok(await validateTrail([first, await hand(first), approved, paused]))
})
test('A once incomplete file is timed from the evidence that allowed clearance. Overnight version selection cannot move that arrival.', async () => {
  const first = await begin('N06')
  const ask = await request(first)
  const reply = await add(ask, 'N06R', base + hour)
  const [a, b] = reply.state.files.filter((f) => f.history)
  const selected = await step(
    reply,
    {
      type: 'select',
      reason: 'The new loss report covers the full requested period.',
      pairs: [{ old: a.id, current: b.id }],
    },
    'assistant',
    base + day,
  )
  assert.equal(serviceClock(ask.state, base + day).cohort, 'unresolved')
  assert.equal(serviceClock(ask.state, base + day).answer, null)
  assert.equal(serviceClock(selected.state, base + day).cohort, 'later')
  assert.equal(serviceClock(selected.state, base + day).start, reply.event.time)
  assert.equal(serviceClock(selected.state, base + day).result, 'overdue')
  assert.equal(priority(selected.state, 'assistant', base + day).firstDue, true)
  assert.equal(priority(selected.state, 'assistant', base + day).dueLabel, 'Overdue')
})
test('Protect old exceptions, put fits first for the same deadline and never rank an unverified dispute as ready', async () => {
  const first = await begin('N01')
  const issue = await begin('N05', base - hour)
  const larger = await begin('N02', base + hour)
  const dispute = await begin('T01', base)
  const old = await begin('T07', base - day)
  const waiting = await request(dispute)
  const desk = ordered(
    [first, issue, dispute, larger, old].map((x) => x.state),
    'assistant',
    base + 2 * hour,
  )
  assert.equal(desk[0].s.id, old.state.id)
  assert.deepEqual(
    desk
      .slice(1, 3)
      .map((x) => x.s.id)
      .sort(),
    ['TF-N01', 'TF-N02'],
  )
  assert.equal(desk[3].priority.fitReady, false)
  assert.equal(desk[3].priority.firstDue, true)
  assert.equal(desk[4].s.id, dispute.state.id)
  assert.equal(priority(waiting.state, 'assistant', base + hour).group, 'Waiting')
  const legacy = structuredClone(first.state)
  delete legacy.firstComplete
  assert.equal(capturePacket(legacy, legacy), undefined)
  assert.equal(serviceClock(legacy, base).cohort, 'unknown')
})
test('Revision-specific allocation keeps manual review and exceptions visible. A decline does not turn a guide fit into a miss.', async () => {
  const a = await begin('N01')
  const b = await hand(a)
  const c = await decide(b, 'decline')
  const d = await answer(c)
  const series = [a, b, c, d]
  const data: Desk = {
    role: 'underwriter',
    run: 'test',
    samples: [],
    items: [d.state],
    events: series.map((x) => x.event),
  }
  const visits = [
    { role: 'assistant' as const, caseId: a.state.id, revision: 1, ms: 52000, opens: 1, clicks: 2 },
    { role: 'underwriter' as const, caseId: a.state.id, revision: 2, ms: 8000, opens: 0, clicks: 1 },
    { role: 'underwriter' as const, caseId: a.state.id, revision: 3, ms: 12000, opens: 0, clicks: 2 },
    { role: 'chief' as const, caseId: a.state.id, revision: 3, ms: 5000, opens: 0, clicks: 1 },
  ]
  const stats = effortSummary(data, visits)
  assert.equal(stats.goals.all, 25000)
  assert.equal(stats.goals.share, 0.8)
  assert.equal(stats.goals.time.unknown, 5000)
  assert.equal(stats.goals.arrival.sameDay, 1)
  assert.equal(stats.rows[0].clock.outcome, 'decline')
  assert.equal(stats.assistantMs, 52000)
  assert.equal(allocation([], visits).unknown, 25000)
  assert.equal(summarizeOutcomes([]).share, null)
  assert.equal(summarizeOutcomes([]).arrival.rate, null)
  const x = await hand(await begin('J01'))
  const change = await add(x, 'J01C')
  assert.equal(x.event.work?.kind, 'guide')
  assert.equal(change.event.work, undefined)
  assert.equal(
    allocation([x.event, change.event], [{ role: 'underwriter', revision: x.state.rev, ms: 100 }]).guide,
    100,
  )
})
test('The thirteen staged examples and foreground work on them cannot inflate the pilot results', () => {
  const history = staged as unknown as Snapshot[]
  const items = [...new Map(history.map((x) => [x.state.id, x.state])).values()]
  const stats = effortSummary(
    { role: 'underwriter', run: 'test', items, events: history.map((t) => t.event), samples: [] },
    [{ role: 'underwriter', revision: 2, caseId: 'TF-1046', ms: 4500, opens: 1, clicks: 1 }],
  )
  assert.equal(stats.writerMs, 4500)
  assert.equal(stats.goals.arrival.total, 0)
  assert.equal(stats.goals.all, 0)
})
test('The eight-file demonstration replays actual approval and transfer checks from the sample mail', async () => {
  const replay = await buildServiceExample()
  assert.deepEqual(JSON.parse(JSON.stringify(replay)), demo)
  assert.deepEqual(
    replay.rows.map((x) => x.clock.result),
    ['sameDay', 'sameDay', 'late', 'overdue', 'unavailable', 'sameDay', 'unavailable', 'due'],
  )
  assert.deepEqual(replay.goals.arrival, {
    total: 5,
    sameDay: 2,
    late: 1,
    overdue: 1,
    due: 1,
    unavailable: 0,
    paused: 0,
    rate: 0.4,
  })
  assert.equal(replay.goals.later.sameDay, 1)
  assert.equal(replay.goals.unresolved, 2)
  assert.equal(replay.goals.share, 0.75)
  assert.equal(replay.goals.time.manual, 240000)
  assert.equal(replay.goals.time.exception, 600000)
  assert.equal(replay.rows[1].amount, 30_000_000)
  assert.equal(replay.rows[1].allocation.guide, 21 * 60000)
})
