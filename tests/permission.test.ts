import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openSubmission, act, receive } from '../server/workflow'
import { makeMail } from '../server/mail'
import { type Snapshot, type Role, lines } from '../domain/model'
import { remainingLines } from '../domain/secondLook'
import { hasOpenHold, releaseReview, scopeGate } from '../domain/scope'
import { brokerPlan } from '../domain/requests'
const raw = (id: string) => readFileSync('public/samples/' + id + '.eml')
const base = Date.parse('2026-12-30T15:05:00Z')
const reason = 'I checked the latest message against the filed instructions.'
const add = (s: Snapshot, id: string) => receive(s, raw(id), 'assistant', s.state.updated + 60_000)
const reply = (s: Snapshot, body: string, subject = 'Re: Quarry') =>
  receive(s, makeMail(body, subject, '', [], s.state.messages.at(-1)), 'assistant', s.state.updated + 60_000)
const action = (s: Snapshot, data: unknown, by: Role = 'assistant') =>
  act(s, data, by, s.state.updated + 1000)
const hold = async () => add(await openSubmission(raw('T02'), 'TF-PERM', base), 'T02P')
const lift = (s: Snapshot, line: string, by: Role = 'assistant') =>
  action(s, { type: 'release', line, approve: true, reason }, by)
const clear = (s: Snapshot, line: string) => action(s, { type: 'scope', line, approve: true, reason })
const handoff = (s: Snapshot, line: string) => {
  const review = remainingLines(s.state).map((l) => l.ref.field)
  return action(s, {
    type: 'handoff',
    line,
    approve: true,
    value: 10_000_000,
    reading: 'same',
    note: reason,
    ...(review.length
      ? {
          mailReview: {
            lines: review,
            reason: 'I checked the payroll note. It was about a separate line of business.',
          },
        }
      : {}),
  })
}

test('A different task is not a property release. A separate written confirmation still lets the file progress.', async () => {
  const third = await add(await hold(), 'T02I')
  const review = releaseReview(third.state)
  assert.equal(review.choices.length, 0)
  assert.equal(review.concern?.id, 'M3.1')
  assert.equal(brokerPlan(third.state, third.state.updated).draft, '')
  for (const l of lines(third.state.messages.at(-1)!)) {
    await assert.rejects(lift(third, l.id))
    await assert.rejects(clear(third, l.id))
  }
  const fourth = await add(third, 'T02R')
  assert.equal(hasOpenHold(fourth.state), true)
  assert.deepEqual(
    releaseReview(fourth.state).choices.map((t) => t.id),
    ['M4.1'],
  )
  await assert.rejects(lift(fourth, 'M3.1'))
  await assert.rejects(lift(fourth, 'M4.1', 'underwriter'))
  await assert.rejects(action(fourth, { type: 'release', line: 'M4.1', approve: false, reason }))
  const resumed = await lift(fourth, 'M4.1')
  assert.equal(resumed.state.analysis.amount, 10_000_000)
  assert.equal(hasOpenHold(resumed.state), false)
  const ready = await handoff(resumed, 'M4.1')
  assert.equal(ready.state.owner, 'underwriter')
  assert.equal(ready.state.verification?.mailReview?.lines.includes('M3.1'), true)
})

test('A subject or postscript can narrow permission even if the first sentence is direct.', async () => {
  const stop = await hold()
  for (const [subject, body] of [
    ['Re: Quarry', 'Please resume the submission.\nLeah Reed\nP.S. Not until after the lender calls.'],
    [
      'Re: go-ahead',
      'Please proceed.\nOn Tuesday Jane wrote:\n> No go-ahead yet\nThis still needs board approval.',
    ],
    ['Re: Quarry', 'Please lift the hold.\nThe client needs a price for the fleet only.'],
    ['DRAFT for internal review', 'Please proceed.'],
    ['Re: Quarry', 'Please resume if the bank approves.'],
  ]) {
    const r = await reply(stop, body, subject)
    assert.deepEqual(releaseReview(r.state).choices, [], subject)
    await assert.rejects(lift(r, 'M3.1'))
    await assert.rejects(clear(r, 'M3.1'))
    if (subject.startsWith('DRAFT')) {
      const second = await reply(r, 'Please resume the submission.', 'Re: ' + subject)
      await assert.rejects(lift(second, 'M4.1'))
    }
  }
})

test('Written permission cannot silently erase a different condition from an intervening message', async () => {
  const stop = await hold()
  let checked = 0
  for (const set of ['follow-up', 'reserve']) {
    const replies: string[][] = JSON.parse(readFileSync('tests/fixtures/' + set + '.json', 'utf8'))
    for (const [id, goal, , subject, body] of replies) {
      if (goal !== 'check') continue
      const reported = await reply(stop, body, subject)
      const explicit = await reply(reported, 'Please resume the submission. Both locations remain as filed.')
      await assert.rejects(clear(explicit, 'M4.1'), id)
      const resolved = await lift(explicit, 'M4.1')
      assert.equal(hasOpenHold(resolved.state), false, id)
      assert.equal(resolved.state.analysis.amount, null, id)
      assert.equal(scopeGate(resolved.state).allowed, false, id)
      await assert.rejects(clear(resolved, 'M4.1'), id)
      await assert.rejects(handoff(resolved, 'M4.1'), id)
      checked++
    }
  }
  assert.equal(checked, 12)
})

test('A location total cannot be applied to the portfolio. A specific restatement may support the original amounts.', async () => {
  const s = await openSubmission(raw('T02'), 'TF-LOC', base)
  const changed = await reply(s, 'For Loom Way the total is now $7,125,000.')
  assert.ok(changed.state.analysis.problems.some((r) => r.code === 'broker_allocation'))
  const vague = await reply(changed, 'Please use the original schedule as filed.')
  await assert.rejects(clear(vague, 'M3.1'))
  const swapped = await reply(
    vague,
    'I confirm the original value for 42 Loom Way is $10,000,000 and the total across all sites is $6,250,000.',
  )
  assert.equal(
    swapped.state.analysis.statements?.find((r) => r.code === 'broker_allocation')?.resolvedBy,
    undefined,
  )
  assert.equal(swapped.state.analysis.amount, null)
  const correct = await reply(
    vague,
    'I confirm the original value for 42 Loom Way is $6,250,000 and the total across all sites is $10,000,000.',
  )
  const fact = correct.state.analysis.statements?.find((r) => r.code === 'broker_allocation')
  assert.ok(fact?.resolvedBy?.some((r) => r.field === 'M4.1'))
  assert.equal(fact?.resolvedBy?.length, 4)
})

test('A conservative stop can recover through clearer permission and a separate manual reading', async () => {
  const stopped = await reply(await hold(), 'Please lift the hold.\nLeah Reed', 'Quarry Lane / local')
  assert.equal(releaseReview(stopped.state).concern?.id, 'M3.S')
  const later = await reply(stopped, 'Please resume the submission. Both locations remain as filed.')
  const released = await lift(later, 'M4.1')
  const manual = await action(released, { type: 'manual', reason, approve: true })
  const returned = await action(
    manual,
    { type: 'return', reason: 'Earlier note requested release. Latest reply confirms the whole submission.' },
    'underwriter',
  )
  const ready = await clear(returned, 'M4.1')
  assert.equal(ready.state.analysis.amount, 10_000_000)
})
