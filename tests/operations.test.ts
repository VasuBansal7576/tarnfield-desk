import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { act, openSubmission, receive, validateTrail } from '../server/workflow'
import { makeMail, unpack, contents } from '../server/mail'
import { brokerPlan } from '../domain/requests'
import { calendarDay, dayLabel, followUpDay, effectiveDay, weekdaysBetween } from '../domain/clock'
import { priority, ordered, nextCase, nextVisible } from '../domain/priority'
import { effortSummary, sampleClock } from '../domain/effort'
import { valueNotices } from '../domain/values'
import { type Snapshot, type Desk, activeFiles, lines } from '../domain/model'
import { scopeGate } from '../domain/scope'
import { policyRecord } from '../domain/policy'
import { nextMove } from '../desk/shared'
import { briefFor, compareFiles, missingCitations } from '../domain/brief'
import seeds from '../server/generated/initial.json'
const base = Date.parse('2026-12-18T16:00:00Z')
const day = 86400000
const file = (id: string) => readFileSync('public/samples/' + id + '.eml')
const first = (id: string) => openSubmission(file(id), 'TF-' + id, base)
const add = (c: Snapshot, key: string, when = c.state.updated + 1000) =>
  receive(c, file(key), 'assistant', when)
const say = (c: Snapshot, text: string, subject = 'Follow up') =>
  receive(c, makeMail(text, subject, '', [], c.state.messages.at(-1)), 'assistant', c.state.updated + 1000)
const send = (c: Snapshot, when = c.state.updated + 1000, body = brokerPlan(c.state, when).draft) =>
  act(c, { type: 'send', body, approve: true }, 'assistant', when)
const check = (c: Snapshot, line: string) =>
  act(
    c,
    { type: 'scope', line, reason: 'Compared the new forms against the written instruction.', approve: true },
    'assistant',
    c.state.updated + 1000,
  )
const hand = (c: Snapshot, value = 10_000_000, line = 'M1.3') =>
  act(
    c,
    { type: 'handoff', approve: true, line, reading: 'same', value, note: 'Review the evidence links.' },
    'assistant',
    c.state.updated + 1000,
  )
const compare = (c: Snapshot) => {
  const files = activeFiles(c.state)
  const pairs = files
    .filter((f) => f.mail === c.state.messages.length)
    .flatMap((f) =>
      files
        .filter((t) => t.kind === f.kind && t.mail < f.mail)
        .map((old) => ({ old: old.id, current: f.id })),
    )
  return act(
    c,
    { type: 'select', pairs, reason: 'The replacement is confirmed by the broker in writing.' },
    'assistant',
    c.state.updated + 1000,
  )
}
const decision = {
  type: 'decision',
  action: 'quote',
  approve: true,
  reason: 'Both locations reconcile and claims history is current.',
}
test('The $500k change withdraws a handoff, requires the right two files, limits quote authority and reaches the policy record', async () => {
  const steps = [await first('T02')],
    last = () => steps.at(-1)!
  steps.push(await hand(last()))
  steps.push(await add(last(), 'T02C'))
  const changed = last().state
  assert.ok(changed.messages[1].withdrewHandoff)
  assert.equal(changed.verification, undefined)
  const v = valueNotices(changed)[0]
  assert.deepEqual(
    [v.requested, v.proposed, v.filed, v.line, v.source.field],
    [6750000, 10500000, 6250000, 'M2.1', 'E7'],
  )
  assert.deepEqual(v.needs, ['application', 'schedule'])
  assert.equal(changed.analysis.amount, null)
  assert.equal(changed.analysis.minimum, null)
  assert.equal(changed.analysis.problems[0].code, 'broker_value')
  await assert.rejects(hand(last(), 10_000_000, 'M2.1'))
  await assert.rejects(hand(last(), 10_500_000, 'M2.1'))
  await assert.rejects(act(last(), decision, 'underwriter', base + 3100))
  await assert.rejects(check(last(), 'M2.1'))
  const irrelevant = await say(last(), 'The loss runs are current. The claim is closed.')
  await assert.rejects(check(irrelevant, 'M3.1'))
  assert.equal(irrelevant.state.analysis.problems[0].code, 'broker_value')
  steps.push(await send(last()))
  assert.equal(last().state.sent[0].questions?.length, 2)
  steps.push(await add(last(), 'T02S'))
  assert.deepEqual(
    brokerPlan(last().state, base + 5000).rows.map((x) => x.status),
    ['checking', 'promised'],
  )
  const versioned = last()
  await assert.rejects(send(versioned, base + 5000, 'Please resend the claims reports.'))
  steps.push(await compare(last()))
  const partial = last().state
  const plan = brokerPlan(partial, base + day)
  assert.deepEqual(
    plan.rows.map((x) => x.status),
    ['resolved', 'promised'],
  )
  assert.equal(plan.draft, '')
  assert.equal(priority(partial, 'assistant', base + day).group, 'Waiting')
  assert.equal(nextMove(partial, 'assistant', base + day).key, 'reply')
  await assert.rejects(send(last(), base + day, 'Please follow up on the application.'))
  const due = brokerPlan(partial, base + 4 * day)
  assert.equal(due.due, true)
  assert.equal(due.toAsk.length, 1)
  assert.match(due.draft, /revised application/)
  assert.doesNotMatch(due.draft, /schedule|construction|claims/)
  await assert.rejects(check(last(), 'M3.1'))
  steps.push(await add(last(), 'T02A'))
  steps.push(await compare(last()))
  assert.equal(last().state.analysis.amount, null)
  assert.equal(scopeGate(last().state).allowed, true)
  assert.equal(brokerPlan(last().state, base + 6000).resolved, 2)
  steps.push(await check(last(), 'M4.1'))
  assert.equal(last().state.analysis.minimum, 'senior')
  await assert.rejects(hand(last(), 10_000_000, 'M4.1'))
  steps.push(await hand(last(), 10_500_000, 'M4.1'))
  const assigned = last()
  const brief = assigned.state.verification!.brief!
  assert.equal(brief.total[0].text, '$10,500,000')
  assert.ok(brief.changes.some((x) => x.values[0].source.field === 'M2.1'))
  assert.ok(brief.changes.some((x) => x.values[0].text === '$6,250,000' && x.values[1].text === '$6,750,000'))
  const tamper = structuredClone(assigned)
  tamper.state.verification!.brief!.total[0].text = '$12'
  await assert.rejects(
    act(tamper, { ...decision, action: 'refer', to: 'senior' }, 'underwriter', last().state.updated + 1000),
    /evidence has changed/i,
  )
  await assert.rejects(act(last(), decision, 'underwriter', last().state.updated + 1000), /above/)
  steps.push(
    await act(
      last(),
      { ...decision, action: 'refer', to: 'senior' },
      'underwriter',
      last().state.updated + 1000,
    ),
  )
  steps.push(await act(last(), decision, 'senior', last().state.updated + 1000))
  const record = policyRecord(last().state)
  assert.equal(record.decision.role, 'senior')
  assert.equal(record.totalInsuredValue, 10_500_000)
  assert.deepEqual(record.decisionBrief, brief)
  assert.equal(await validateTrail(steps), true)
})
test('A pause survives a partial reply and a quoted or conditional release. Only a new authored release can be confirmed.', async () => {
  const initial = await hand(await first('T02'))
  const stop = await add(initial, 'T02P')
  assert.equal(stop.state.messages.at(-1)?.reading.intent, 'hold')
  const neutral = await add(stop, 'T02N')
  assert.equal(neutral.state.analysis.draft, '')
  for (const message of [
    'Please proceed only if they call.',
    '> Please resume the file.',
    'Please proceed with auto only.',
    'We may proceed tomorrow.',
    'Not yet. Do not proceed.',
  ]) {
    const item = await say(neutral, message, 'Re: Release')
    assert.equal(scopeGate(item.state).allowed, false, message)
    await assert.rejects(check(item, 'M4.1'))
    await assert.rejects(send(item, base + 7 * day, 'Should we contact your client?'))
  }
  const released = await add(neutral, 'T02G')
  assert.equal(scopeGate(released.state).allowed, true)
  assert.equal(released.state.analysis.amount, null)
  const good = await check(released, 'M4.1')
  assert.equal(good.state.analysis.amount, 10_000_000)
})
test('Do not clear a simultaneous hold and correction with a release alone', async () => {
  const c = await say(await first('T02'), 'Please pause this file. Please use $6,750,000 for 42 Loom Way.')
  assert.equal(c.state.messages.at(-1)?.reading.intent, 'hold')
  assert.ok(c.state.analysis.problems.some((p) => p.code === 'broker_value'))
  assert.equal(c.state.analysis.draft, '')
  const later = await say(c, 'Please resume the submission.')
  await assert.rejects(check(later, 'M3.1'))
  assert.equal(later.state.analysis.amount, null)
  assert.equal(nextMove(later.state, 'assistant').label, 'Verify release')
  const lifted = await act(
    later,
    {
      type: 'release',
      line: 'M3.1',
      reason: 'The broker explicitly requests that we resume.',
      approve: true,
    },
    'assistant',
    base + 5000,
  )
  assert.equal(lifted.state.analysis.amount, null)
  assert.ok(lifted.state.analysis.problems.some((p) => p.code === 'broker_value'))
  assert.match(lifted.state.analysis.draft, /revised application/)
  await assert.rejects(hand(lifted, 10_000_000, 'M3.1'))
})
test('Two questions, proof of construction and one remaining promised report', async () => {
  const a = await send(await first('M06-1'))
  assert.equal(a.state.sent[0].questions!.length, 2)
  const reply = await add(a, 'M06-2')
  const book = activeFiles(reply.state).filter((f) => f.sheet)
  assert.equal(compareFiles(book[0], book[1])[0].values[1].text, 'Masonry')
  const partial = await compare(reply)
  const pending = brokerPlan(partial.state, base + day)
  assert.equal(pending.resolved, 1)
  assert.equal(pending.open, 1)
  assert.equal(pending.rows[0].evidence[0].file, book[1].id)
  assert.equal(pending.rows[1].reply?.field, 'M2.1')
  assert.equal(pending.draft, '')
  const afterWeekend = base + 4 * day
  const due = brokerPlan(partial.state, afterWeekend)
  assert.match(due.draft, /Property loss run/)
  assert.doesNotMatch(due.draft, /construction|masonry/i)
  const reminded = await send(partial, afterWeekend)
  assert.equal(reminded.state.sent[1].reminder, true)
  assert.equal(reminded.state.sent[1].questions!.length, 1)
  await assert.rejects(send(reminded, afterWeekend + 30_000, due.draft))
  const final = await add(reminded, 'M06-3')
  assert.equal(brokerPlan(final.state, afterWeekend + 5000).open, 0)
  assert.equal(final.state.analysis.amount, 11950000)
  assert.equal(final.state.analysis.minimum, 'senior')
  assert.equal(final.state.analysis.draft, '')
})
test('Staff controls which items an edited request tracks and cannot silently add fake tasks', async () => {
  const a = await first('N04')
  const items = brokerPlan(a.state, base).toAsk
  const command = {
    type: 'send',
    body: 'Please provide your loss history for this account.',
    approve: true,
    questionIds: [items[1].id],
  }
  const after = await act(a, command, 'assistant', base + 1000)
  assert.equal(after.state.sent[0].questions?.length, 1)
  assert.equal(after.state.sent[0].questions?.[0].group, 'history')
  await assert.rejects(act(a, { ...command, questionIds: ['fake'] }, 'assistant', base + 1000))
  await assert.rejects(
    act(a, { ...command, questionIds: [items[0].id, items[0].id] }, 'assistant', base + 1000),
  )
})
test('Priorities are role-specific and obey reminders, pause, elapsed time, term dates and closed state', async () => {
  const items = [...new Map((seeds as unknown as Snapshot[]).map((x) => [x.state.id, x.state])).values()]
  const now = Date.parse('2026-12-31T20:10:00Z')
  const assistant = ordered(items, 'assistant', now)
  assert.equal(assistant[0].s.example, 'T02')
  assert.equal(assistant.at(-1)?.s.stage, 'quoted')
  // A late construction / liability change can invalidate a handoff even
  // when the property amount stays exactly the same.
  assert.equal(nextCase(items, 'TF-1040', 'assistant', now)?.example, 'J01')
  assert.equal(assistant[1].priority.reason, 'Handoff withdrawn')
  // Dec 28's overdue reminder then the Dec 30 complete applications, ahead of a partial reply.
  assert.equal(nextCase(items, 'TF-1049', 'assistant', now)?.example, 'N06')
  assert.deepEqual(
    assistant.slice(3, 6).map((x) => x.s.example),
    ['N03', 'N01', 'M06-1'],
  )
  const sorted = assistant.slice(0, 3).reverse()
  assert.equal(nextVisible(sorted, sorted[0].s.id)?.id, sorted[1].s.id)
  assert.equal(nextVisible(sorted.slice(0, 1), sorted[0].s.id), undefined)
  assert.equal(nextVisible(sorted.slice(1), sorted[0].s.id)?.id, sorted[1].s.id)
  assert.equal(ordered(items, 'underwriter', now)[0].s.owner, 'underwriter')
  assert.equal(assistant.find((x) => x.s.example === 'N06')?.priority.due, true)
  assert.equal(assistant.find((x) => x.s.example === 'N04')?.priority.group, 'Waiting')
  const earlier = await first('N01')
  const paused = await say(earlier, 'Do not quote yet.')
  assert.equal(priority(paused.state, 'assistant', base + 6 * day).group, 'Waiting')
  assert.equal(dayLabel(followUpDay(base)), 'Dec 22')
  assert.equal(weekdaysBetween(calendarDay(base), calendarDay(base + 4 * day)), 2)
  assert.equal(effectiveDay('02/01/27 to 02/01/28'), effectiveDay('2027-02-01'))
  assert.equal(effectiveDay('02/30/27 to 02/28/28'), Infinity)
})
test('Every brief citation points to a numbered authored line, cell or PDF mark', () => {
  for (const { state: s } of seeds as unknown as Snapshot[]) {
    if (!s.verification) continue
    const b = briefFor(s, s.verification.evidence)!
    assert.deepEqual(s.verification.brief, b)
    assert.deepEqual(missingCitations(s, b), [])
    const bad = structuredClone(b)
    bad.total[0].source.field = 'missing'
    assert.equal(missingCitations(s, bad).length, 1)
    const cells = [
      b.email,
      ...b.total,
      ...b.exceptions,
      ...[...b.profile, ...b.sites, ...b.losses, ...b.changes].flatMap((x) => x.values),
    ]
    for (const { source: r } of cells) {
      if (r.file.startsWith('mail-')) {
        assert.ok(lines(s.messages[Number(r.file.slice(5)) - 1]).some((l) => l.id === r.field))
        continue
      }
      const doc = s.files.find((f) => f.id === r.file)!
      assert.ok(
        doc.marks[r.field] ||
          doc.sheet?.rows.flat().some((c) => c.r === r.field) ||
          r.field === doc.sheet?.totalRef,
        s.id + ' ' + r.field,
      )
    }
  }
})
test('Active time caps idle gaps, excludes blur and distinguishes broker and assistant elapsed time', async () => {
  const clock = { last: 0, through: 0 }
  assert.equal(sampleClock(clock, 0, 'start'), 0)
  assert.equal(sampleClock(clock, 2000, 'activity'), 2000)
  assert.equal(sampleClock(clock, 120000, 'tick'), 30000)
  assert.equal(sampleClock(clock, 140000, 'pause'), 0)
  assert.equal(sampleClock(clock, 300000, 'start'), 0)
  assert.equal(sampleClock(clock, 301000, 'pause'), 1000)
  const a = await first('T01')
  const b = await send(a, base + 3000)
  const c = await send(b, base + 4 * day)
  const d = await add(c, 'T01a', base + 5 * day)
  const desk: Desk = {
    role: 'assistant',
    items: [d.state],
    events: [a, b, c, d].map((x) => x.event),
    run: 'demo',
    samples: [],
  }
  const res = effortSummary(desk, [
    { caseId: a.state.id, role: 'assistant', revision: 1, ms: 1000, opens: 2, clicks: 7 },
  ])
  assert.equal(res.assistantMs, 1000)
  assert.equal(res.rows[0].elapsedToContact, 3000)
  assert.equal(res.rows[0].elapsedToResponse, null)
  assert.equal(res.rows[0].brokerMs, 5 * day - 3000)
  assert.equal(res.requests, 2)
})

test('A reviewer can stop even a verified case. Later written permission is required and the original reading is retained.', async () => {
  const clean = await first('T02')
  const assigned = await hand(clean)
  const flag = {
    type: 'flag',
    kind: 'hold',
    line: 'M1.3',
    reason: 'I read the instruction as requiring further permission.',
    approve: true,
  }
  await assert.rejects(act(assigned, flag, 'assistant', base + 2000))
  await assert.rejects(act(assigned, { ...flag, line: 'M2.1' }, 'underwriter', base + 2000))
  await assert.rejects(act(assigned, { ...flag, approve: false }, 'underwriter', base + 2000))
  const stopped = await act(assigned, flag, 'underwriter', base + 2000)
  assert.equal(stopped.state.owner, 'assistant')
  assert.deepEqual(stopped.state.messages[0].reading, clean.state.messages[0].reading)
  assert.equal(stopped.state.verification, undefined)
  assert.equal(stopped.state.analysis.amount, null)
  assert.equal(brokerPlan(stopped.state, base + 4000).paused, true)
  await assert.rejects(act(stopped, decision, 'underwriter', base + 3000))
  await assert.rejects(hand(stopped))
  await assert.rejects(send(stopped, base + 3000, 'We are writing to confirm that we received your email.'))
  await assert.rejects(check(stopped, 'M1.3'))
  const neutral = await say(stopped, 'Thanks for the update. I will talk to the client.')
  const lift = {
    type: 'release',
    line: 'M2.1',
    reason: 'Written permission from the broker has now arrived.',
    approve: true,
  }
  await assert.rejects(act(neutral, lift, 'assistant', base + 4000))
  const released = await say(neutral, 'Please resume. Use the original schedule as filed.')
  const revised = await act(released, { ...lift, line: 'M3.1' }, 'assistant', base + 5000)
  // Lifting the pause does not silently dismiss a separate open reading.
  const reviewed = revised.state.analysis.problems.length ? await check(revised, 'M3.1') : revised
  assert.equal(reviewed.state.analysis.amount, 10_000_000)
  const verified = await hand(reviewed, 10_000_000, 'M3.1')
  assert.ok(verified.state.verification?.brief?.changes.some((x) => x.label === 'Written release'))
  const closed = await act(verified, decision, 'underwriter', base + 8000)
  assert.equal(policyRecord(closed.state)?.reviewerFlags?.[0].by, 'underwriter')
  assert.equal(policyRecord(closed.state)?.writtenRelease?.line, 'M3.1')
  await assert.rejects(act(closed, flag, 'underwriter', base + 8000))
})
test('Citing the same message cannot clear a human clarification flag', async () => {
  const clean = await first('T02')
  const flag = {
    type: 'flag',
    kind: 'clarify',
    line: 'M1.3',
    reason: 'An unusual condition needs written confirmation.',
    approve: true,
  }
  const stop = await act(clean, flag, 'assistant', base + 1000)
  assert.equal(scopeGate(stop.state).allowed, false)
  assert.equal(stop.state.analysis.amount, null)
  await assert.rejects(check(stop, 'M1.3'))
  await assert.rejects(act(stop, flag, 'assistant', base + 2000))
  const waiting = await send(stop)
  const still = await say(waiting, 'Thanks, I got your message.')
  await assert.rejects(check(still, 'M2.1'))
  const answer = await say(
    still,
    'Please use the original schedule as filed. No changes to property coverage.',
  )
  const checked = await check(answer, 'M3.1')
  assert.equal(checked.state.analysis.amount, 10_000_000)
})

test('An unsolicited promise defers only the promised item, prepares a preview and permits one reviewed reminder when due', async () => {
  const raw = await unpack(file('N04'))
  const docs = raw.attachments.map((x) => ({ bytes: contents(x.content), filename: x.filename! }))
  const pkt = makeMail(
    'Please review the attached property schedule. I will forward the loss runs tomorrow.',
    'Property request',
    raw.from!.address!,
    docs,
  )
  const a = await openSubmission(pkt, 'TF-PROMISE', base)
  const plan = brokerPlan(a.state, base)
  assert.deepEqual(
    plan.toAsk.map((q) => q.group),
    ['locations'],
  )
  assert.equal(plan.rows.find((q) => q.group === 'history')?.status, 'promised')
  assert.doesNotMatch(plan.draft, /claims|loss history|loss runs/i)
  const sent = await send(a)
  const after = brokerPlan(sent.state, base + day)
  assert.ok(after.scheduledDraft)
  assert.equal(after.draft, '')
  assert.equal(after.reviewDay, followUpDay(base))
  await assert.rejects(send(sent, base + day, after.scheduledDraft))
  const due = brokerPlan(sent.state, base + 4 * day)
  assert.equal(due.reminder, true)
  assert.equal(due.draft, after.scheduledDraft)
  assert.equal(due.toAsk.length, 2)
})
test('An unrelated reply cannot cause a duplicate request or postpone the follow-up', async () => {
  const req = await send(await first('N06'))
  const original = brokerPlan(req.state, base + day)
  const reply = await say(req, 'Got your message. Thank you for reviewing the attached application.')
  const next = brokerPlan(reply.state, base + day)
  assert.equal(next.reviewDay, original.reviewDay)
  assert.ok(next.scheduledDraft)
  assert.equal(next.draft, '')
  assert.equal(nextMove(reply.state, 'assistant', base + day).key, 'reply')
  await assert.rejects(send(reply, base + day, next.scheduledDraft))
  assert.equal(brokerPlan(reply.state, base + 4 * day).draft, original.scheduledDraft)
})
test('Internal work never marks a first response to the broker', async () => {
  const packet = await hand(await first('T02'))
  const later = priority(packet.state, 'underwriter', base + 4 * day)
  assert.match(later.detail, /2 weekdays since intake/)
  const flagged = await say(packet, 'You may proceed with the property quote.')
  assert.equal(flagged.state.owner, 'assistant')
})

test('Informal pauses stop all contact and survive stale readings even when a routine sentence comes first', async () => {
  const verified = await hand(await first('T02'))
  for (const note of [
    'Keep this one in the drawer while I run it past the partners.',
    'Put this in your back pocket until I get in touch.',
    'Please sit on this one until the board votes.',
    'Internal review only. No distribution.',
    'Please take no further action on this file.',
    'Nothing leaves your office before I sign off.',
    'Tell your assistant to hold off for the time being.',
    'No green light to quote yet.',
    'This is for discussion only.',
    'Pricing is under embargo for now.',
    'Please keep everything strictly internal.',
    'This is for your eyes alone while I talk to our board. See our written notes in the margin.',
    'Defer this placement until we have the permit.',
  ]) {
    const paused = await say(verified, 'Please review the property schedule internally. ' + note)
    assert.equal(paused.state.messages[1].reading.intent, 'hold', note)
    assert.equal(paused.state.analysis.amount, null)
    assert.equal(paused.state.analysis.draft, '')
    assert.equal(paused.state.verification, undefined)
    await assert.rejects(hand(paused, 10_000_000, 'M2.1'))
    await assert.rejects(send(paused, base + 5000, 'Can you confirm the original locations?'))
    const historical = structuredClone(paused.state)
    const m = historical.messages[1]
    m.reading = { ...m.reading, method: 'astra-cache', version: 'Prior cached reading', intent: 'other' }
    assert.equal(brokerPlan(historical, base + day).paused, true)
  }
})
test('A mention of an internal document is not an embargo and a conditional release is not permission', async () => {
  const start = await first('T02')
  for (const body of [
    'Please review the attached property schedule. We filed our internal report last month.',
    'The client kept the original report in a drawer. Please quote both properties as filed.',
    'Please use the attached application as filed. The auto quote is for discussion only.',
  ]) {
    const c = await say(start, body)
    assert.equal(c.state.analysis.amount, 10000000, body)
  }
  const hold = await add(start, 'T02P')
  for (const note of [
    'Please proceed.\nThis is for internal review only.',
    'Please proceed.\nOnly if our client approves in writing.',
    'You may quote now.\nNot yet for the second location.',
  ]) {
    const reply = await say(hold, note)
    assert.equal(scopeGate(reply.state).allowed, false, note)
    await assert.rejects(
      act(
        reply,
        { type: 'release', approve: true, reason: 'Testing partial approval and release.', line: 'M3.1' },
        'assistant',
        base + 4000,
      ),
    )
  }
  const yes = await say(hold, 'You may proceed with the property quote.')
  assert.equal(scopeGate(yes.state).allowed, true)
})
