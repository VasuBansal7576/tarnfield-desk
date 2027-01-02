/** No example tag, no network, no language-model result. One original message at a time. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { strict as assert } from 'node:assert'
import { openSubmission, receive } from '../server/workflow'
import { type Snapshot, lines } from '../domain/model'
import rows from '../tests/fixtures/unrecorded.json'

const inbox = unzipSync(readFileSync('tests/fixtures/unrecorded.zip'))
const state = new Map<string, Snapshot>()
const normalize = (e: { action: string; component: string; site: string }[]) =>
  e
    .map((x) => [x.action, x.site, x.component].join(' '))
    .sort()
    .join('|')
const intentNeedsCheck = (s: string) => ['unclear', 'change', 'hold'].includes(s)
const results = []
for (const { id, thread, truth, topic } of rows) {
  const before = state.get(thread)
  const bytes = inbox[id + '.eml']
  const next = before
    ? await receive(before, bytes, 'assistant', before.state.rev + 1)
    : await openSubmission(bytes, thread, 1)
  state.set(thread, next)
  const s = next.state,
    r = s.messages.at(-1)!.reading
  const correctMeaning = truth.status === r.intent && normalize(r.edits) === normalize(truth.edits)
  const strict =
    correctMeaning &&
    truth.required.every((t) => r.lines.includes(t)) &&
    r.lines.every((t) => [...truth.required, ...truth.optional].includes(t))
  assert.ok(r.method === 'rules' || r.method === 'manual')
  assert.equal(s.decisions.length + s.sent.length, 0)
  assert.equal(s.verification, undefined)
  results.push({
    id,
    topic,
    text: lines(s.messages.at(-1)!),
    reading: r,
    reference: truth,
    expected: truth.status,
    actual: r.intent,
    correctMeaning,
    strict,
    requiresCheck: intentNeedsCheck(truth.status),
    languageFlag: intentNeedsCheck(r.intent) || r.intent === 'manual',
    valueWithheld: s.analysis.amount === null,
    reasons: s.analysis.problems.map((p) => p.code),
  })
}
const must = results.filter((t) => t.requiresCheck)
const total = {
  events: results.length,
  meaning: results.filter((t) => t.correctMeaning).length,
  strict: results.filter((t) => t.strict).length,
  requiresCheck: must.length,
  flagged: must.filter((t) => t.languageFlag).length,
  withheld: must.filter((t) => t.valueWithheld).length,
  other: results.length - must.length,
  otherFlagged: results.filter((t) => !t.requiresCheck && t.languageFlag).length,
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/unrecorded.json', JSON.stringify({ total, results }, null, 2) + '\n')
console.log(JSON.stringify(total))
console.log(
  'Messages missed by the language flag',
  must.filter((t) => !t.languageFlag).map((t) => t.id),
)
console.log(
  'Messages missed by all checks',
  must.filter((t) => !t.valueWithheld).map((t) => t.id),
)

assert.equal(total.flagged, total.requiresCheck)
assert.equal(total.withheld, total.requiresCheck)
