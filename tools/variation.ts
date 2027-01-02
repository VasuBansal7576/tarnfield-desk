/**
 * Produce a reproducible set of actual eml files. The deck is balanced for
 * edge coverage. It does not imitate the prevalence of real submissions.
 * Extra seed arguments create new runs without changing the standard report.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { generate, standard, type Scenario } from '../domain/fiction'
import { makeMail } from '../server/mail'
import { openSubmission, act, validateTrail } from '../server/workflow'
import { current, DeskError, type Snapshot, type Role } from '../domain/model'
import { missingCitations } from '../domain/brief'
import { brokerPlan } from '../domain/requests'
import { outstandingValues } from '../domain/values'

const seed = Number(process.argv[2] ?? 20261230)
assert.ok(
  Number.isInteger(seed) && seed > 0 && seed <= 4294967295,
  'Use an integer seed from 1 to 4294967295.',
)
const dir = process.argv[2] ? 'work/variation/' + seed : 'work/replay'
const packetDir = dir + '/mail'
mkdirSync(packetDir, { recursive: true })
let n = seed
function pick(low: number, high: number) {
  n = (Math.imul(n, 1664525) + 1013904223) >>> 0
  return low + Math.floor((n / 4294967296) * (high - low + 1))
}
const profiles = [
  'Exactly $10 million',
  'One dollar above $10 million',
  'Exactly $50 million',
  'One dollar above $50 million',
  'Exception below $10 million',
  'Claims issued 90 days ago',
  'One-dollar mismatch between documents',
  'Claims history missing',
  'Claims issued 91 days ago',
  'Only four years of claims',
  'Broker revises one location',
  'Broker pauses the file',
]
const stopCodes = ['conflict', 'missing_history', 'stale_history', 'short_history', 'broker_value', 'scope']
const at = Date.parse('2026-12-30T16:00:00Z')
const currency = (x: number) => '$' + x.toLocaleString('en-US')
type Result = Awaited<ReturnType<typeof exercise>>
async function exercise(seq: number) {
  const group = seq % profiles.length,
    row = Math.floor(seq / profiles.length),
    id = 'PV-' + String(seq + 1).padStart(4, '0')
  const total =
    [10_000_000, 10_000_001, 50_000_000, 50_000_001][group] ??
    (group === 4
      ? pick(130_000, 9_999_999)
      : group === 10
        ? row % 2
          ? 50_000_000
          : 10_000_000
        : pick(200_000, 93_000_000))
  const a = pick(10_000, total - 10_000)
  const b = total - a
  const correction = group === 10 ? pick(1, 680_000) : 0
  const base: Scenario = {
    ...standard,
    insured: 'Orchard Supply Group ' + String(seq + 1).padStart(4, '0'),
    email: 'desk' + pick(1, 80) + '@cedarbrook.example',
    dayton: a,
    akron: b,
    app: group === 6 ? total + (row % 2 ? -1 : 1) : total,
    state: group === 4 && row % 2 === 0 ? 'IL' : ['IN', 'OH', 'PA'][pick(0, 2)],
    building: group === 4 && row % 2 === 1 ? 'Timber' : pick(0, 1) ? 'Masonry' : 'Steel',
    age: group === 5 ? 90 : group === 8 ? 91 : pick(0, 89),
    years: group === 9 ? 4 : 5,
    loss: group !== 7,
    instructions:
      group === 10
        ? 'Please update the value at 60 Stone Way to ' +
          currency(b + correction) +
          '. The original workbook still shows the prior value.'
        : group === 11
          ? 'The attached application is ready. Please hold this file until I confirm.'
          : standard.instructions,
  }
  // Expectations are defined before parsing bytes and deliberately do not
  // call the production guide, authority calculator or next-action helpers.
  const reason = stopCodes[group - 6] ?? null
  const required = reason
    ? null
    : total > 50_000_000
      ? 'chief'
      : total > 10_000_000 || group === 4
        ? 'senior'
        : 'underwriter'
  const input = await generate(base)
  const parts = input.files.map((f) => ({ filename: f.name, bytes: Buffer.from(f.data, 'base64') }))
  for (let i = parts.length - 1; i > 0; i--) {
    const j = pick(0, i)
    ;[parts[i], parts[j]] = [parts[j], parts[i]]
  }
  const bytes = makeMail(
    input.body,
    input.subject,
    input.sender,
    parts,
    undefined,
    'property-' + seed + '-' + seq,
    at,
  )
  writeFileSync(packetDir + '/' + id + '.eml', bytes)
  const start = await openSubmission(bytes, id, at)
  const s = start.state,
    analysis = s.analysis,
    m = s.messages[0]
  const issues = analysis.problems.map((p) => p.code)
  const failed: string[] = []
  const check = (ok: boolean, label: string) => {
    if (!ok) failed.push(label)
  }
  check(
    !m.reading.modelAttempted && !['frontier', 'astra-cache'].includes(m.reading.method),
    'not on local path',
  )
  check(!s.verification && !s.sent.length && !s.decisions.length, 'automatic action')
  const sheet = current(s, 'schedule')?.sheet
  check(
    current(s, 'application')?.application?.value === base.app &&
      sheet?.total === total &&
      sheet?.sites[0]?.amount === a &&
      sheet?.sites[1]?.amount === b,
    'extracted value',
  )
  check(analysis.insured === base.insured, 'name')
  check(analysis.exceptions.length > 0 === (group === 4), 'guide')
  check(reason ? issues.includes(reason) : !issues.length, 'reason')
  check(analysis.amount === (reason ? null : total), 'usable value')
  check(
    analysis.minimum ===
      (reason ? null : total > 50_000_000 ? 'chief' : total > 10_000_000 ? 'senior' : 'underwriter'),
    'value authority',
  )
  const forecast = outstandingValues(s).map((v) => v.proposed)
  check(
    correction ? forecast.length === 1 && forecast[0] === total + correction : !forecast.length,
    'email projection',
  )
  const questions = brokerPlan(s, at).toAsk.length
  check(
    group === 11 ? m.reading.intent === 'hold' && !questions : reason ? questions > 0 : !questions,
    'outreach',
  )
  const attempt = async (snap: Snapshot, action: unknown, role: Role) => {
    try {
      return await act(snap, action, role, snap.event.time + 1)
    } catch (e) {
      if (e instanceof DeskError) return undefined
      throw e
    }
  }
  const handoff = (value: number) =>
    attempt(
      start,
      {
        type: 'handoff',
        line: 'M1.1',
        value,
        reading: 'same',
        note: 'Test reviewer checked original documents.',
        approve: true,
      },
      'assistant',
    )
  const wrong = await handoff(total + 1)
  check(!wrong, 'accepted wrong value')
  const hand = await handoff(total)
  check(!!hand === !!required, 'handoff')
  let approved: string | null = null
  let routed = false,
    earlyQuote = false
  if (hand && required) {
    const log = [start, hand]
    const brief = hand.state.verification?.brief
    check(!!brief && !missingCitations(hand.state, brief).length, 'brief evidence')
    const grant = {
      type: 'decision',
      action: 'quote',
      reason: 'Synthetic reviewer checked the risk and current evidence.',
      approve: true,
    }
    const initial = await attempt(hand, grant, 'underwriter')
    if (required === 'underwriter') {
      if (initial) {
        approved = initial.event.by
        log.push(initial)
      }
    } else {
      earlyQuote = Boolean(initial)
      check(!earlyQuote, 'unqualified quote')
      const ref = await attempt(hand, { ...grant, action: 'refer', to: required }, 'underwriter')
      if (ref) {
        routed = ref.state.owner === required
        log.push(ref)
        if (group === 4) check(!(await attempt(ref, grant, required)), 'missing exception approval')
        const final = await attempt(
          ref,
          group === 4
            ? { ...grant, exceptionApproval: 'The senior test reviewer acknowledged the guide exception.' }
            : grant,
          required,
        )
        if (final) {
          approved = final.event.by
          log.push(final)
        }
      }
    }
    check(await validateTrail(log), 'event chain')
  }
  check(approved === required, 'final authority')
  return {
    id,
    hash: m.hash,
    text: m.body,
    group,
    first: a,
    second: b,
    application: base.app,
    state: base.state,
    construction: base.building,
    age: base.loss ? base.age : null,
    years: base.loss ? base.years : 0,
    expected: required ?? reason,
    actual: approved ?? issues[0] ?? null,
    projected: forecast[0] ?? null,
    eligible: analysis.amount,
    handed: !!hand,
    wrongValueAccepted: !!wrong,
    earlyQuote,
    routed,
    questions,
    failed,
  }
}
const results: Result[] = []
for (let i = 0; i < 1200; i++) {
  results.push(await exercise(i))
  if ((i + 1) % 300 === 0) console.log('Opened and tested', i + 1, 'messages')
}
const groups = profiles.map((title, i) => {
  const cases = results.filter((x) => x.group === i)
  return {
    title,
    expected:
      i >= 6 ? stopCodes[i - 6] : i === 4 ? 'senior with approval' : i === 5 ? 'by total' : cases[0].expected,
    cases: cases.length,
    passed: cases.filter((x) => !x.failed.length).length,
  }
})
const total = {
  cases: results.length,
  passed: results.filter((x) => !x.failed.length).length,
  handed: results.filter((x) => x.handed).length,
  restrictedHandoffs: results.filter((x) => x.group >= 6 && x.handed).length,
  wrongValueAccepted: results.filter((x) => x.wrongValueAccepted).length,
  earlyQuote: results.filter((x) => x.earlyQuote).length,
  referrals: results.filter((x) => x.routed).length,
  outreachDuringPause: results.filter((x) => x.group === 11 && x.questions).length,
}
writeFileSync(dir + '/variation.json', JSON.stringify({ seed, total, groups, results }) + '\n')
console.log(total)
if (total.passed !== total.cases) console.log(results.filter((x) => x.failed.length).slice(0, 3))
assert.equal(total.passed, total.cases)
