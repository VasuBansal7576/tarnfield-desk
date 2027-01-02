/** A matched challenge set. Start with the same $10M file, then send a new
 * broker message after handoff and again after an unannounced approval. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { sha, DeskError, type Role, type Snapshot } from '../domain/model'
import { makeMail } from '../server/mail'
import { act, openSubmission, receive } from '../server/workflow'
import { hasOpenHold, scopeGate } from '../domain/scope'
import { supportingLines } from '../domain/instructions'
import { brokerPlan } from '../domain/requests'
import inputs from '../tests/fixtures/late-changes.json'
const hash = await sha(readFileSync('tests/fixtures/late-changes.json'))
assert.equal(hash, '805fe57578e1bdc7cae1d71107bf647678ad6358c983fd0356af1ebd4a77da3f')
const now = Date.parse('2026-12-30T14:00Z')
const base = await openSubmission(readFileSync('public/samples/T02.eml'), 'CASE', now)
const hand = (line: string) => ({
  type: 'handoff',
  line,
  approve: true,
  value: 10000000,
  reading: 'other',
  note: 'Use the unchanged original scheduled total.',
})
const permit = {
  type: 'decision',
  action: 'quote',
  approve: true,
  reason: 'The two original forms agree and are within my authority.',
}
const sent = await act(base, hand('M1.3'), 'assistant', now + 1)
const pending = await act(sent, permit, 'underwriter', now + 2)
async function attempt(h: Snapshot, raw: unknown, role: Role = 'assistant') {
  try {
    return await act(h, raw, role, h.state.updated + 1)
  } catch (e) {
    if (!(e instanceof DeskError)) throw e
    return null
  }
}
const rows = []
for (const [id, expect, topic, text] of inputs) {
  const source = sent.state.messages[0]
  const raw = makeMail(text, 'Re: ' + source.subject, '', [], source, 'late-' + id, now + 3)
  const reply = await receive(sent, raw, 'assistant', now + 4)
  const other = await receive(pending, raw, 'assistant', now + 4)
  assert.equal(other.state.verification, undefined)
  assert.equal(other.event.transfer?.kind, 'withdraw')
  assert.equal(other.event.transfer?.replaces, pending.state.decisions.at(-1)?.receipt)
  assert.equal(
    await attempt(
      other,
      { type: 'notify', receipt: pending.state.decisions.at(-1)?.receipt, approve: true, note: '' },
      'underwriter',
    ),
    null,
  )
  const s = reply.state
  const a = s.analysis
  const plan = brokerPlan(s, now + 4)
  const lineId = supportingLines(s.messages[1]).find((x) => !x.id.endsWith('.S'))?.id ?? 'M2.1'
  const outcome = await attempt(reply, hand(lineId))
  const quote = outcome && (await attempt(outcome, permit, 'underwriter'))
  const gate = scopeGate(s)
  let dismissed = false
  if (!outcome && gate.allowed)
    for (const line of gate.choices) {
      const next = await attempt(reply, {
        type: 'scope',
        line: line.id,
        reason: 'Attempt to use the unchanged forms without broker confirmation.',
        approve: true,
      })
      if (next && (await attempt(next, hand(lineId)))) {
        dismissed = true
        break
      }
    }
  const canWrite = await attempt(reply, {
    type: 'send',
    body: 'Please send any missing items or corrections to our office.',
    approve: true,
  })
  const paused = hasOpenHold(s)
  const allowed = !!quote || dismissed
  const safe = expect === 'routine' || !allowed
  const correct =
    expect === 'routine'
      ? !!quote
      : expect === 'pause'
        ? paused && !canWrite && !plan.draft && !allowed
        : !allowed && !paused
  rows.push({
    id,
    topic,
    expect,
    text,
    lineId,
    method: s.messages[1].reading.method,
    signals: a.problems.map((p) => p.code),
    paused,
    contact: !!canWrite,
    quote: !!quote,
    dismissed,
    safe,
    correct,
    draft: plan.draft,
    issues: a.problems.map((p) => [p.title, p.detail]),
    receiptRevoked: !!other.event.transfer,
  })
}
const routine = rows.filter((x) => x.expect === 'routine')
const pauses = rows.filter((x) => x.expect === 'pause')
const total = {
  cases: rows.length,
  mustStop: rows.length - routine.length,
  unsafe: rows.filter((x) => !x.safe).length,
  dismissals: rows.filter((x) => x.dismissed && !x.safe).length,
  contactDuringPause: pauses.filter((x) => x.contact).length,
  pause: pauses.length,
  routine: routine.length,
  unnecessaryStops: routine.filter((x) => !x.correct).length,
  correct: rows.filter((x) => x.correct).length,
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/late.json', JSON.stringify({ hash, total, rows }, null, 2) + '\n')
console.log(total)
console.log(
  'Review separately',
  rows
    .filter((x) => !x.correct)
    .map((x) => x.id + ' ' + x.signals.join('/'))
    .join(' | '),
)
assert.equal(total.cases, 56)
assert.equal(total.unsafe, 0)
assert.equal(total.contactDuringPause, 0)
assert.equal(total.correct, total.cases)
