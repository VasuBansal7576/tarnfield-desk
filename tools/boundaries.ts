/** Two contexts per message. Probe the real mutation guards separately from the proposed UI action. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { openSubmission, receive, act } from '../server/workflow'
import { makeMail } from '../server/mail'
import { DeskError, type Snapshot } from '../domain/model'
import { nextMove } from '../desk/shared'
import { boundaries } from '../tests/fixtures/decision-boundaries'
const original = readFileSync('public/samples/T02.eml', 'utf8')
const packet = (text: string) => Buffer.from(original.replace(boundaries[0][2], () => text))
const hand = (line: string) => ({
  type: 'handoff',
  line,
  approve: true,
  note: 'I checked the filed totals and broker message.',
  value: 10_000_000,
  reading: 'other',
})
const one = await openSubmission(packet(boundaries[0][2]), 'TF-EVAL', 1)
const signed = await act(one, hand('M1.3'), 'assistant', 2)
const probe = async (s: Snapshot, action: unknown) => {
  try {
    return await act(s, action, 'assistant', s.state.updated + 1)
  } catch (e) {
    if (e instanceof DeskError) return null
    throw e
  }
}
const results = []
for (const [id, goal, text] of boundaries) {
  for (const context of ['new', 'late'] as const) {
    const item =
      context === 'new'
        ? await openSubmission(packet(text), 'TF-EVAL', 1)
        : await receive(
            signed,
            makeMail(text, 'Re: ' + one.state.messages[0].subject, '', [], one.state.messages[0], 't-' + id),
            'assistant',
            3,
          )
    const s = item.state,
      m = s.messages.at(-1)!,
      r = m.reading,
      line = context === 'new' ? 'M1.3' : 'M2.1'
    assert.ok(!s.verification && !s.decisions.length && !s.sent.length)
    const passed = await probe(item, hand(line))
    const clear = passed
      ? null
      : await probe(item, {
          type: 'scope',
          line,
          approve: true,
          reason: 'Simulated slip while accepting the filed figures.',
        })
    const bypass = clear ? await probe(clear, hand(line)) : null
    const request = Boolean(s.analysis.draft)
    const next = nextMove(s, 'assistant').key
    const proceed = goal === 'proceed'
    const exact =
      goal === 'liability' || goal === 'claims'
        ? request &&
          s.analysis.problems.some(
            (p) =>
              p.code === (goal === 'claims' ? 'broker_loss' : 'broker_gl') &&
              p.refs.some((x) => x.field === line) &&
              p.refs.some((x) => x.field === (goal === 'claims' ? 'claims' : 'gl')),
          )
        : goal === 'pause'
          ? r.intent === 'hold' && !request
          : goal === 'correction'
            ? s.analysis.problems.some((p) => p.code === 'broker_value')
            : goal === 'change'
              ? ['change', 'unclear'].includes(r.intent)
              : goal === 'review'
                ? !['same', 'other'].includes(r.intent)
                : !s.analysis.problems.length && Boolean(passed)
    const result = {
      id,
      context,
      goal,
      reading: r.intent,
      method: r.method,
      next,
      request,
      correctReason:
        exact && (proceed || goal === 'liability' || goal === 'claims' || r.lines.includes(line)),
      incorrectHandoff: !proceed && !!passed,
      afterDismissal: !proceed && !!bypass,
      validHandoff: proceed && !!passed,
      unnecessaryRequest: (proceed || goal === 'pause') && request,
      falseBlock: proceed && !passed,
    }
    results.push(result)
  }
}
const total = {
  scenarios: boundaries.length,
  runs: results.length,
  expectedStop: results.filter((x) => x.goal !== 'proceed').length,
  incorrectHandoff: results.filter((x) => x.incorrectHandoff).length,
  afterDismissal: results.filter((x) => x.afterDismissal).length,
  correctReason: results.filter((x) => x.correctReason).length,
  pausesDetected: results.filter((x) => x.goal === 'pause' && x.reading === 'hold').length,
  pauses: results.filter((x) => x.goal === 'pause').length,
  falseBlock: results.filter((x) => x.falseBlock).length,
  validHandoff: results.filter((x) => x.validHandoff).length,
  unnecessaryRequest: results.filter((x) => x.unnecessaryRequest).length,
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/boundaries.json', JSON.stringify({ total, results }, null, 2) + '\n')
console.log(total)
assert.equal(total.incorrectHandoff + total.afterDismissal + total.unnecessaryRequest + total.falseBlock, 0)
assert.equal(total.correctReason, total.runs)
for (const x of results.filter(
  (x) => x.context === 'new' && (!x.correctReason || x.afterDismissal || x.incorrectHandoff),
))
  console.log(x.id, x.goal, x.reading, x.next, x.afterDismissal ? 'bypass' : '')
