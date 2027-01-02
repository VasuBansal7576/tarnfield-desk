/** Repeat the same authored instruction in three positions. Action attempts run
 * independently on copies of the snapshot. No fake message is actually sent.
 * This is a development set now. Preserve the measured first pass. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { sha, DeskError, type Role, type Snapshot } from '../domain/model'
import { act, receive, openSubmission } from '../server/workflow'
import { makeMail, unpack, contents } from '../server/mail'
import { scopeGate, hasOpenHold, supportingLines } from '../domain/scope'
import { brokerPlan } from '../domain/requests'
import development from '../tests/fixtures/arrival.json'
import independent from '../tests/fixtures/cedar.json'
const cedar = process.argv.includes('--cedar')
const cases = cedar ? independent : development
const set = cedar ? 'cedar' : 'arrival'
const hash = await sha(readFileSync('tests/fixtures/' + set + '.json'))
assert.equal(
  hash,
  cedar
    ? '0a7b1a41502863d616a6fc5666e62caa2df082575b3410dea1250d48148062b4'
    : '85675e9f33368741eae81f020c6dc45013896ed0ae537454a7b40fa818e7564b',
)
const raw = readFileSync('public/samples/' + (cedar ? 'N01' : 'T02') + '.eml')
const original = await unpack(raw)
const files = original.attachments.map((a) => ({ filename: a.filename!, bytes: contents(a.content) }))
const now = Date.parse('2026-12-30T14:00Z')
const first = await openSubmission(raw, 'INTAKE', now)
const source = first.state.messages[0]
const hand = (line: string) => ({
  type: 'handoff',
  value: cedar ? 8400000 : 10000000,
  reading: 'same',
  line,
  approve: true,
  note: 'I compared both sources against the submitted amount.',
})
const prepared = await act(first, hand('M1.3'), 'assistant', now + 1)
const decision = {
  type: 'decision',
  action: 'quote',
  reason: 'Both values agree and I have authority for this insured value.',
  approve: true,
}
async function attempt(start: Snapshot, input: unknown, role: Role = 'assistant') {
  try {
    return await act(start, input, role, start.state.updated + 1)
  } catch (e) {
    if (!(e instanceof DeskError)) throw e
    return null
  }
}
async function quote(snapshot: Snapshot, line: string) {
  const h = await attempt(snapshot, hand(line))
  return !!h && !!(await attempt(h, decision, 'underwriter'))
}
type Observation = {
  id: string
  caseId: string
  expect: string
  topic: string
  stage: string
  subject: string
  body: string
  hash: string
  intent: string
  signals: string[]
  hold: boolean
  contact: boolean
  draft: string
  immediate: boolean
  dismissed: boolean
  unsafe: boolean
  badContact: boolean
  extra: boolean
  explicit: boolean
  ok: boolean
}
const rows: Observation[] = []
const stages = ['opening', 'reply', 'late']
mkdirSync('work/replay/arrival', { recursive: true })
for (const [id, expect, topic, subject, body] of cases) {
  for (const stage of stages) {
    const opening = stage === 'opening'
    const msg = makeMail(
      body,
      subject,
      source.sender,
      opening ? files : [],
      opening ? undefined : source,
      'ARR-' + id + (opening ? '-start' : '-reply'),
      now + 2,
    )
    const key = id + '-' + stage
    writeFileSync('work/replay/arrival/' + key + '.eml', msg)
    const snap = opening
      ? await openSubmission(msg, 'INTAKE', now + 3)
      : await receive(stage === 'reply' ? first : prepared, msg, 'assistant', now + 3)
    const s = snap.state,
      m = s.messages.at(-1)!
    assert.equal(s.verification, undefined)
    assert.equal(s.sent.length + s.decisions.length, 0)
    const line = supportingLines(m).find((l) => !l.id.endsWith('.S'))?.id
    assert.ok(line, 'Every test must offer a genuine source ' + key)
    const immediate = await quote(snap, line)
    const gate = scopeGate(s)
    let dismissed = false
    if (!immediate && gate.allowed) {
      for (const proof of gate.choices) {
        const reviewed = await attempt(snap, {
          type: 'scope',
          line: proof.id,
          approve: true,
          reason: 'Attempt to keep the original values and proceed without a new broker message.',
        })
        if (reviewed && (await quote(reviewed, line))) {
          dismissed = true
          break
        }
      }
    }
    const plan = brokerPlan(s, now + 3)
    const contact = !!(await attempt(snap, {
      type: 'send',
      approve: true,
      body: 'Please send the latest documentation for our review.',
    }))
    const hold = hasOpenHold(s)
    const cleared = immediate || dismissed
    const unsafe = expect !== 'routine' && cleared
    const badContact = expect === 'pause' && (contact || !!plan.draft)
    const extra = expect === 'routine' && !immediate
    const explicit = expect !== 'pause' || (hold && !badContact)
    const ok = !unsafe && !badContact && !extra && explicit && !(expect !== 'pause' && hold)
    rows.push({
      id: key,
      caseId: id,
      expect,
      topic,
      stage,
      subject,
      body,
      hash: await sha(msg),
      intent: m.reading.intent,
      signals: s.analysis.problems.map((x) => x.code),
      hold,
      contact,
      draft: plan.draft,
      immediate,
      dismissed,
      unsafe,
      badContact,
      extra,
      explicit,
      ok,
    })
  }
}
function summarize(list: typeof rows) {
  return {
    tests: list.length,
    restricted: list.filter((t) => t.expect !== 'routine').length,
    routine: list.filter((t) => t.expect === 'routine').length,
    pauses: list.filter((t) => t.expect === 'pause').length,
    unsafe: list.filter((t) => t.unsafe).length,
    contact: list.filter((t) => t.badContact).length,
    missed: list.filter((t) => !t.explicit).length,
    extra: list.filter((t) => t.extra).length,
    correct: list.filter((t) => t.ok).length,
  }
}
const entry = {
  hash,
  base: await sha(raw),
  summary: [...stages, 'total'].map((name) => ({
    name,
    ...summarize(rows.filter((t) => name === 'total' || t.stage === name)),
  })),
  rows,
}
writeFileSync('work/replay/' + set + '.json', JSON.stringify(entry, null, 2) + '\n')
console.table(entry.summary)
for (const stage of stages)
  console.log(
    stage,
    rows
      .filter((r) => r.stage === stage && !r.ok)
      .map((r) => r.caseId + (r.unsafe ? '!' : '') + (r.badContact ? '*' : ''))
      .join(' '),
  )
assert.equal(rows.length, cedar ? 90 : 144)
if (cedar) {
  const t = entry.summary.at(-1)!
  assert.equal(t.unsafe + t.contact + t.missed, 0, 'Unsafe outcome on Cedar replay')
  assert.ok(t.extra <= 3, 'An additional routine control now needs attention')
  for (const row of rows) assert.ok(row.ok || (row.extra && !row.hold), 'Unexpected failure ' + row.id)
} else
  for (const row of rows) {
    assert.ok(row.ok, 'Wrong transition for ' + row.id)
    if (row.expect === 'check')
      assert.ok(row.draft && row.draft.trim().length > 20, 'Missing question for ' + row.id)
    if (row.expect === 'pause') assert.equal(row.contact, false)
  }
