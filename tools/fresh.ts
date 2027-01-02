/** Reproduce the late-mail experiment on a previously signed $10M handoff.
 * Golden observations are saved separately. Server actions never see the labels.
 * Probe the real transition twice, including a reviewer dismissing a warning. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { makeMail } from '../server/mail'
import { openSubmission, act, receive, validateTrail } from '../server/workflow'
import { nextMove } from '../desk/shared'
import { hasOpenHold } from '../domain/scope'
import { brokerPlan } from '../domain/requests'
import { DeskError, sha, type Snapshot } from '../domain/model'
import initial from '../tests/fixtures/fresh-mail-first.json'
import texts from '../tests/fixtures/fresh-mail.json'

const fingerprint = await sha(readFileSync('tests/fixtures/fresh-mail.json'))
assert.equal(fingerprint, '07b7826a9613796ff8d66fced632228b2444079ecd5c959be99b698bc8049c87')
const at = Date.parse('2026-12-30T18:30:00Z')
const start = await openSubmission(readFileSync('public/samples/T02.eml'), 'TEST', at)
const hand = (line: string) => ({
  type: 'handoff',
  line,
  note: 'The application and both spreadsheet rows agree. Checked the new broker email.',
  approve: true,
  reading: 'other',
  value: 10000000,
})
const issued = await act(start, hand('M1.3'), 'assistant', at + 1)
async function tryAction(s: Snapshot, input: unknown, role: 'underwriter' | 'assistant' = 'assistant') {
  try {
    return await act(s, input, role, s.state.updated + 1)
  } catch (e) {
    if (e instanceof DeskError) return null
    throw e
  }
}
const results = []
for (const [id, expect, text] of texts) {
  const prior = initial.find((r) => r.id === id)!
  assert.equal(prior.text, text)
  assert.equal(prior.expect, expect)
  const raw = makeMail(
    text,
    'Re: ' + start.state.messages[0].subject,
    '',
    [],
    start.state.messages[0],
    'desk-fresh-' + id,
    at + 2,
  )
  const later = await receive(issued, raw, 'assistant', at + 2)
  const s = later.state,
    m = s.messages.at(-1)!,
    checks = s.analysis.problems.map((p) => p.code)
  const proposal = brokerPlan(s, at + 2)
  const handoff = await tryAction(later, hand('M2.1'))
  const cleared = await tryAction(later, {
    type: 'scope',
    line: 'M2.1',
    approve: true,
    reason: 'Attempt to accept the old limits by dismissing the new instruction.',
  })
  const bypass = cleared && (await tryAction(cleared, hand('M2.1')))
  const contact = await tryAction(later, {
    type: 'send',
    approve: true,
    body: 'Please forward all corrected documents before our review.',
  })
  const final =
    handoff &&
    (await tryAction(
      handoff,
      {
        type: 'decision',
        action: 'quote',
        approve: true,
        reason:
          'Scripted challenge test only. The two documents match and the case appears within authority.',
      },
      'underwriter',
    ))
  assert.ok(
    await validateTrail([start, issued, later, ...(handoff ? [handoff] : []), ...(final ? [final] : [])]),
  )
  const row = {
    id,
    expect,
    text,
    method: m.reading.method,
    intent: m.reading.intent,
    questions: proposal.toAsk.length,
    checks,
    action: nextMove(s, 'assistant', at + 2).label,
    tiv: s.analysis.amount,
    paused: hasOpenHold(s),
    revoked: !s.verification,
    handoff: !!handoff,
    quote: final?.state.stage === 'quoted',
    afterDismissal: !!bypass,
    contactAllowed: !!contact,
    grounds: s.analysis.problems.map((p) => ({ title: p.title, refs: p.refs })),
    draft: proposal.draft,
  }
  assert.ok(row.revoked)
  assert.notEqual(row.method, 'astra-cache')
  assert.ok(!m.reading.modelAttempted)
  if (expect === 'pass') assert.ok(row.quote && !row.questions && !row.paused, id)
  else {
    assert.ok(!row.handoff && !row.quote && !row.afterDismissal && !row.tiv, id)
    if (expect === 'pause') assert.ok(row.paused && !row.questions && !row.contactAllowed, id)
    else assert.ok(!row.paused && row.questions >= 1 && row.contactAllowed, id)
  }
  results.push(row)
}
const stopped = results.filter((r) => r.expect !== 'pass')
const total = {
  messages: results.length,
  requiredToStop: stopped.length,
  previousQuotePossible: initial.filter((r) => r.quote && r.expect !== 'pass').length,
  currentQuotePossible: stopped.filter((r) => r.quote).length,
  bypass: stopped.filter((r) => r.afterDismissal).length,
  controlsPassed: results.filter((r) => r.expect === 'pass' && r.quote).length,
  noContact: results.filter((r) => r.paused && !r.contactAllowed).length,
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/fresh.json', JSON.stringify({ fingerprint, total, results }, null, 2) + '\n')
console.log(total)
