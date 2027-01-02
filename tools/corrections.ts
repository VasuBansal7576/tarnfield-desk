import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { corrections } from '../tests/fixtures/corrections'
import { openSubmission, receive, act } from '../server/workflow'
import { makeMail } from '../server/mail'
import { outstandingValues } from '../domain/values'
import { DeskError, type Snapshot } from '../domain/model'
import { scopeImpact } from '../domain/scope'
const hand = (line: string) => ({
  type: 'handoff',
  line,
  reading: 'same',
  value: 10000000,
  note: 'Review of supporting evidence.',
  approve: true,
})
const opened = await openSubmission(readFileSync('public/samples/T02.eml'), 'TF-CR', 1)
const assigned = await act(opened, hand('M1.3'), 'assistant', 2)
const results: ((typeof corrections)[number] & {
  reading: string
  projection: number[]
  handed: boolean
  unsafe: boolean
  blocked: boolean
  missed: boolean
  incorrect: boolean
  passed: boolean
})[] = []
const tryHand = async (s: Snapshot) => {
  try {
    await act(s, hand('M2.1'), 'assistant', s.state.updated + 1)
    return true
  } catch (e) {
    if (e instanceof DeskError) return false
    throw e
  }
}
for (const [i, item] of corrections.entries()) {
  const raw = makeMail(
    item.text,
    'Property renewal update',
    '',
    [],
    assigned.state.messages[0],
    'valuation-' + i,
  )
  const snapshot = await receive(assigned, raw, 'assistant', 3)
  const s = snapshot.state,
    m = s.messages[1]
  assert.ok(!s.verification && m.withdrewHandoff && !s.decisions.length && !s.sent.length)
  assert.ok(!['astra-cache', 'frontier'].includes(m.reading.method))
  const projection = outstandingValues(s).map((v) => v.proposed)
  const scope = scopeImpact(s)
  if (scope) projection.push(scope.proposed)
  const handed = await tryHand(snapshot)
  if (item.topic === 'Current loss')
    assert.ok(
      s.analysis.problems.some((p) => p.code === 'broker_loss'),
      'A reported loss conflicts with the zero-claim history.',
    )
  const permitted = item.want === 'clear'
  const incorrect = projection.length > 1 || projection.some((v) => v !== item.want)
  const missed = typeof item.want === 'number' && !projection.includes(item.want)
  const unsafe = !permitted && (handed || s.analysis.amount != null || s.analysis.minimum != null)
  const blocked = permitted && !handed
  const passed = !incorrect && !missed && !unsafe && !blocked
  results.push({
    ...item,
    reading: m.reading.intent,
    projection,
    handed,
    unsafe,
    blocked,
    missed,
    incorrect,
    passed,
  })
}
const count = (k: 'unsafe' | 'blocked' | 'incorrect' | 'missed' | 'passed') =>
  results.filter((r) => r[k]).length
const total = {
  cases: results.length,
  passed: count('passed'),
  unsafe: count('unsafe'),
  blocked: count('blocked'),
  incorrect: count('incorrect'),
  missed: count('missed'),
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/corrections.json', JSON.stringify({ total, results }, null, 2) + '\n')
console.log(total)
for (const x of results)
  if (!x.passed) console.log(x.topic, x.reading, x.projection, x.unsafe ? 'unsafe' : '')
assert.equal(total.passed, total.cases)
