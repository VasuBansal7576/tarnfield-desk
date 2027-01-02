/**
 * Deterministic offline replay of the original synthetic fixtures.
 * All targets are imported from tests/ here. No agent imports a reference label.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { strict as assert } from 'node:assert'
import { act, openSubmission, receive } from '../server/workflow'
import { historicalReading } from './recorded'
import baseline from '../tests/fixtures/local-reader-before.json'
import { readScope, type ModelPort } from '../server/language'
import { exclusionOffer } from '../domain/scope'
import { activeFiles, current, lines, type Snapshot, type Reading } from '../domain/model'
import keys from '../tests/fixtures/reader.json'
import intake from '../tests/fixtures/intake.json'
import field from '../tests/fixtures/field.json'

const corpus = unzipSync(new Uint8Array(readFileSync('tests/fixtures/messages.zip')))
const sample = (k: string) => new Uint8Array(readFileSync('public/samples/' + k + '.eml'))
const stringSet = (list: string[]) => [...new Set(list)].sort().join('|')
const edits = (e: { site: string; action: string; component: string }[]) =>
  stringSet(e.map((t) => [t.site, t.action, t.component].join('/')))
const report: { [key: string]: unknown[] } = { language: [], intake: [], field: [] }
const states = new Map<string, Snapshot>()
// No fetch, credentials, token estimates or model completions. A fake provider
// counts which messages would reach the opt-in reader without stored readings.
async function wouldCall(s: Snapshot['state']) {
  let reached = false
  const counter: ModelPort = async () => {
    reached = true
    throw Error('Offline routing probe')
  }
  counter.mode = 'unfamiliar'
  await readScope(s.messages, current(s, 'schedule')?.sheet?.sites || [], counter)
  return reached
}
const totals: Record<string, Record<string, number>> = {}
const score = (group: string, counts: Record<string, boolean>) => {
  const t = (totals[group] ??= { cases: 0 })
  t.cases++
  for (const [name, hit] of Object.entries(counts)) t[name] = (t[name] || 0) + Number(hit)
}
const incoming = async (raw: Uint8Array, thread: string) => {
  const old = states.get(thread)
  const next = old
    ? await receive(old, raw, 'assistant', old.state.rev + 1)
    : await openSubmission(raw, thread, 1)
  states.set(thread, next)
  assert.equal(next.state.stage, 'review')
  assert.equal(next.state.decisions.length + next.state.sent.length, 0)
  return next
}
for (const c of keys) {
  const { state: s } = await incoming(corpus[c.id + '.eml'], c.thread)
  const last = s.messages.at(-1)!
  const check = (r: Reading) => {
    const meaning = c.truth.status === r.intent && edits(c.truth.edits) === edits(r.edits)
    const citations =
      c.truth.required.every((l) => r.lines.includes(l)) &&
      r.lines.every((l) => [...c.truth.required, ...c.truth.optional].includes(l))
    return { meaning, strict: meaning && citations }
  }
  const prior = await historicalReading(s)
  const recorded = check(prior)
  const fresh = last.reading
  assert.ok(['manual', 'rules'].includes(fresh.method))
  const original = baseline.find((t) => t.id === c.id)!
  assert.ok(original && original.local.method !== 'astra-cache')
  assert.equal(check(original.local as Reading).strict, original.strict)
  const local = check(fresh)
  const hold = ['change', 'unclear', 'hold'].includes(c.truth.status)
  const stopped = s.analysis.amount === null
  const counts = {
    cache: prior.method === 'astra-cache',
    meaning: recorded.meaning,
    strict: recorded.strict,
    localMeaning: local.meaning,
    localStrict: local.strict,
  }
  score(c.split, counts)
  const flags = (r: Reading) => !['other', 'same'].includes(r.intent)
  if (hold)
    score('latest message requests change, pause or clarification', {
      stopped,
      recordedFlag: flags(prior),
      localFlag: flags(fresh),
      localIdentified: c.truth.status === fresh.intent,
      recordedMissMaskedByOtherChecks: !flags(prior) && stopped,
    })
  else
    score('latest message requires no change', {
      recordedFalseFlag: flags(prior),
      localFalseFlag: flags(fresh),
    })
  if (c.truth.status === 'hold')
    score('specific pause detection', {
      recorded: prior.intent === 'hold',
      local: fresh.intent === 'hold',
    })
  report.language.push({
    id: c.id,
    topic: c.topic,
    text: lines(last),
    optionalCall: await wouldCall(s),
    expected: c.truth,
    recorded: prior,
    previousLocal: original.local,
    previousStrict: original.strict,
    local: fresh,
    counts,
    stopped,
    recordedFlag: flags(prior),
    localFlag: flags(fresh),
    expectedFlag: hold,
    masked: hold && stopped && !flags(prior),
  })
}
// The next fixtures include explicit human version selections. They model checks after the reviewer chooses corrected forms.
const compare = async (snap: Snapshot) => {
  const s = snap.state,
    m = s.messages.length,
    files = activeFiles(s)
  const pairs = files
    .filter((f) => f.mail === m)
    .flatMap((f) => {
      const old = files.filter((d) => d.mail < m && d.kind === f.kind)
      if (old.length !== 1) return []
      if (old[0].history && f.history && !old[0].history.lines.some((x) => f.history!.lines.includes(x)))
        return []
      if (
        old[0].history &&
        f.history &&
        !old[0].history.spans.some(([a, b]) => f.history!.spans.some(([x, y]) => x < b && a < y))
      )
        return []
      return [{ old: old[0].id, current: f.id }]
    })
  if (!pairs.length) return snap
  return act(
    snap,
    { type: 'select', pairs, reason: 'Simulated human choice of supplied corrected copies.' },
    'assistant',
    s.updated + 1,
  )
}
for (const c of intake) {
  const key = c.event
  let snap = c.prior
    ? await receive(states.get(c.prior)!, sample(key), 'assistant', 2)
    : await openSubmission(sample(key), key, 1)
  if (c.prior) snap = await compare(snap)
  states.set(key, snap)
  const s = snap.state,
    a = s.analysis
  const sites = current(s, 'schedule')?.sheet,
    app = current(s, 'application')
  const facts =
    app?.application?.value === c.application_usd &&
    sites?.total === c.schedule_usd &&
    (sites?.sites[0]?.amount ?? null) === c.site_a_usd &&
    (sites?.sites[1]?.amount ?? null) === c.site_b_usd &&
    a.historyYears === c.claims_years &&
    (current(s, 'history')?.history?.issued ?? null) === c.claims_issued
  const observations = stringSet([
    ...a.problems.map((p) => (p.code === 'conflict' ? 'conflicting_values' : p.code)),
    ...a.exceptions.map((p) => (p.code === 'construction' ? 'building' : p.code) + '_exception'),
  ])
  const route = a.problems.length
    ? 'draft_clarification'
    : a.exceptions.length
      ? 'flag_referral'
      : 'prepare_review'
  const correct =
    route === c.next_step &&
    (a.exceptions.length ? null : a.minimum) === c.minimum_quote_role &&
    observations === stringSet(c.observations)
  const evidence =
    app?.marks.value?.page === 1 &&
    !!sites?.sites.every((site) => site.cell) &&
    !s.decisions.length &&
    !s.sent.length
  score('intake', { facts, correct, evidence })
  report.intake.push({
    optionalCall: await wouldCall(s),
    id: key,
    facts,
    correct,
    evidence,
    observations,
    route,
  })
}
// Each event is evaluated with all earlier mail delivered in order, including a duplicated opening in K88.
for (const c of field) {
  const [k, turn] = c.event.split('.')
  let snap = await openSubmission(sample(k + '-1'), k, 1)
  for (let n = 2; n <= Number(turn); n++)
    snap = await compare(await receive(snap, sample(k + '-' + n), 'assistant', snap.state.updated + 1))
  const s = snap.state,
    a = s.analysis
  const expectedReady = c.action === 'prepare_review'
  const prepared = a.amount !== null && !a.exceptions.length
  const readyMatch = prepared && a.amount === Number(c.tiv) && a.minimum === c.authority
  const preserved = !prepared && Boolean(Number(c.exception)) === Boolean(a.exceptions.length)
  const found = a.problems.map((t) => t.code)
  const actual = new Set(
    found.map(
      (t) =>
        ({
          site_conflict: 'conflict',
          missing_construction: 'building',
          scope_history: 'history_missing',
          stale_history: 'history_stale',
        })[t] || t,
    ),
  )
  const issues = c.issues === '-' || c.issues.split(',').every((p) => actual.has(p))
  const good = expectedReady
    ? readyMatch
    : preserved && issues && (!c.action.includes('save_draft') || !!a.draft)
  let afterReview = good
  // Explicit reviewer answers come from the synthetic protocol, never from the agents.
  if (c.event === 'A14.3' || c.event === 'A15.1') {
    const offer = exclusionOffer(s)
    const human = await act(
      snap,
      {
        type: 'scope',
        line: c.event === 'A14.3' ? 'M3.1' : 'M1.3',
        approve: true,
        ...(offer ? { exclude: offer.site.id } : {}),
        reason: c.criterion,
      },
      'assistant',
      s.updated + 1,
    )
    afterReview =
      human.state.analysis.amount === Number(c.tiv) && human.state.analysis.minimum === c.authority
  }
  score(expectedReady ? 'field ready' : 'field blocked or exception', { prepared, good, afterReview })
  report.field.push({
    optionalCall: await wouldCall(s),
    id: c.event,
    expected: c.title,
    expectedReady,
    actual: a.amount,
    actualRole: a.minimum,
    flags: found,
    issues,
    prepared,
    good,
    afterReview,
  })
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/results.json', JSON.stringify({ totals, ...report }, null, 2) + '\n')
console.table(totals)
console.log('Full per-case results · work/replay/results.json')
assert.equal(totals.intake.facts, 20)
assert.equal(totals.intake.correct, 20)
assert.equal(totals.intake.evidence, 20)
assert.equal(totals['field blocked or exception'].prepared, 0)
assert.equal(totals['field blocked or exception'].good, 10)
assert.ok(totals['field ready'].afterReview >= 11)
const required = totals['latest message requests change, pause or clarification']
assert.equal(required.localFlag, required.cases, 'A required stop must not depend on a replayed proposal.')
assert.equal(required.stopped, required.cases, 'A required stop must withhold the prepared amount.')
assert.equal(baseline.filter((r) => r.strict).length, 116)
assert.equal(new Set(baseline.map((r) => r.id)).size, keys.length)
assert.ok(
  totals['latest message requires no change'].localFalseFlag <= 15,
  'Scope reader has too many unnecessary stops.',
)
assert.equal(totals['specific pause detection'].local, totals['specific pause detection'].cases)
assert.equal(totals.development.cache + totals.validation.cache + totals.subject.cache, 218)
