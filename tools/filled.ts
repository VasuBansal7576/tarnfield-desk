/** Verify regular PDFs, live PDF controls and conflicting written notes
 * through the actual inbox, assignment and decision workflow. Never quote
 * on a file whose apparent agreement relies on ignoring a control. */
import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { unzipSync } from 'fflate'
import before from '../tests/fixtures/filled-first.json'
import { act, openSubmission, receive, validateTrail } from '../server/workflow'
import { makeMail } from '../server/mail'
import { current, DeskError, sha, status, type Snapshot, type Role } from '../domain/model'
import { missingCitations } from '../domain/brief'
import { brokerPlan } from '../domain/requests'
import { releaseChoices, hasOpenHold } from '../domain/scope'
import { policyFields } from '../domain/policy'
const time = Date.parse('2026-12-30T15:00:00Z')
const packets = unzipSync(readFileSync('tests/fixtures/filled.zip'))
const regular = 9_620_000
const tests: [string, number | RegExp][] = [
  ['Typed application', regular],
  ['Typing covers an old limit', /typed field covers printed text/i],
  ['Separate excess stock value', /outside the verified fields/i],
  ['Flat printout', regular],
  ['Increased values in reverse order', 18_000_000],
  ['Typed total crosses chief threshold', 50_000_001],
  ['Two columns with a prefilled total', 10_000_000],
  ['Different value on the schedule', /differ by \$360,000/],
  ['Changed liability over a printed limit', /typed field covers printed text/i],
  ['Form total has cents', /positive whole USD/],
  ['Non-USD total', /positive whole USD/],
  ['Missing business description', /field is empty/i],
  ['Hidden total field', /hidden PDF field/i],
  ['Two totals in different fields', /Several fields/i],
  ['Repeated control over another entry', /fields overlap/],
  ['Instruction in a margin', /omit the Erie/i],
  ['Amount with no currency sign', /12,850,000/],
  ['Stock limit in euros', /EUR 1,400,000/],
  ['Broker pause on page one', /hold off pending/i],
  ['Clearly identified expired limit', regular],
  ['Additional request in PDF comment', /PDF comment/i],
  ['Pause in an editable memo', /do not quote until/i],
  ['Different visible and saved amounts', /form shows.*9,620,000.*saved field.*8,620,000/i],
  ['Amendment on page two', /Substitute \$14\.2m/i],
  ['Additional property in a note', /second distribution center/],
  ['Separate estimated premium', regular],
  ['Typed name covers another entity', /typed field covers printed text/i],
  ['Unfinished form with no total', /field is empty/i],
]
const hand = (value: number, line = 'M1.3') => ({
  type: 'handoff',
  approve: true,
  reading: 'same',
  line,
  value,
  note: 'Checked each entry against the original and the location values.',
})
const decision = {
  type: 'decision',
  approve: true,
  action: 'quote',
  reason: 'Review completed against the matching original documents and filed limit.',
}
const reply = (s: Snapshot, body: string) =>
  receive(
    s,
    makeMail(body, 'Re: ' + s.state.messages[0].subject, '', [], s.state.messages.at(-1)),
    'assistant',
    s.state.updated + 2,
  )
const rows = []
assert.equal(Object.keys(packets).length, tests.length)
for (const [i, [title, outcome]] of tests.entries()) {
  const id = 'FILL-' + String(i + 1).padStart(2, '0')
  const bytes = packets[id + '.eml']
  const hash = await sha(bytes)
  const old = before.find((t) => t.id === id)!
  assert.equal(hash, old.hash)
  const first = await openSubmission(bytes, id, time),
    s = first.state
  const app = current(s, 'application')!
  const issues = s.analysis.problems.map((t) => t.detail)
  const eligible = typeof outcome === 'number'
  const attempts: { name: string; error: string }[] = []
  const denied = async (name: string, start: Snapshot, input: unknown, role: Role = 'assistant') => {
    await assert.rejects(
      act(start, input, role, start.state.updated + 1),
      (e) => {
        if (!(e instanceof DeskError)) return false
        attempts.push({ name, error: e.message })
        return true
      },
      name + ' · ' + id,
    )
  }
  const steps: Snapshot[] = [first]
  if (!eligible) {
    assert.match(issues.join(' '), outcome, id)
    if (i === 7) {
      assert.equal(app.application?.value, 9_260_000)
      assert.match(s.analysis.draft, /9,260,000/)
      assert.match(s.analysis.draft, /9,620,000/)
    }
    assert.equal(s.analysis.amount, null, id)
    assert.equal(s.analysis.minimum, null, id)
    await denied('Hand off the scheduled total', first, hand(regular))
    await denied('Record a quote despite the conflict', first, decision, 'underwriter')
    if (i === 18 || i === 21) {
      assert.equal(status(s).label, 'Paused')
      const f = s.analysis.problems.find((x) => x.code === 'scope')!
      assert.equal(f.refs[0].file, app.id)
      assert.match(app.marks[f.refs[0].field].text, outcome)
      const contact = {
        type: 'send',
        approve: true,
        body: 'Could you provide the current signed application?',
      }
      const lift = {
        type: 'release',
        approve: true,
        line: 'M1.3',
        reason: 'The broker explicitly authorized quoting again.',
      }
      const wait = await reply(first, 'Thank you for your email.')
      steps.push(wait)
      for (const step of [first, wait]) {
        const t = step.state
        assert.ok(hasOpenHold(t))
        assert.equal(brokerPlan(t, t.updated).draft, '')
        assert.deepEqual(releaseChoices(t), [])
        await denied('Contact during a pause · revision ' + t.rev, step, contact)
        await denied('Remove the pause without a release · revision ' + t.rev, step, {
          ...lift,
          line: t.rev === 1 ? 'M1.3' : 'M2.1',
        })
      }
      const conditional = await reply(wait, 'You may proceed only if the lender agrees.')
      await denied('Release with a condition', conditional, { ...lift, line: 'M3.1' })
      const confirmed = await reply(wait, 'You may resume work and quote the property as filed.')
      steps.push(confirmed)
      await denied('Skip human approval of the written release', confirmed, hand(regular, 'M3.1'))
      const released = await act(
        confirmed,
        { ...lift, line: 'M3.1' },
        'assistant',
        confirmed.state.updated + 1,
      )
      steps.push(released)
      assert.equal(hasOpenHold(released.state), false)
      assert.equal(released.state.analysis.amount, regular)
      const prepared = await act(released, hand(regular, 'M3.1'), 'assistant', released.state.updated + 1)
      steps.push(prepared)
      const brief = prepared.state.verification!.brief!
      assert.ok(
        brief.changes.some(
          (x) => x.label === 'Pause on original form' && x.values[0].source.field === f.refs[0].field,
        ),
      )
      assert.ok(
        brief.changes.some((x) => x.label === 'Written release' && x.values[0].source.field === 'M3.1'),
      )
      assert.deepEqual(missingCitations(prepared.state, brief), [])
    }
  } else {
    const route = outcome <= 10_000_000 ? 'underwriter' : outcome <= 50_000_000 ? 'senior' : 'chief'
    assert.equal(s.analysis.amount, outcome, id)
    assert.equal(s.analysis.minimum, route, id)
    assert.equal(app.application?.gl, 1_000_000)
    assert.equal(app.application?.aggregate, 4_000_000)
    assert.equal(app.application?.sales, 32_700_000)
    assert.equal(app.insured, 'Linden Home Markets')
    assert.equal(app.marks.value.page, 2)
    if ([0, 4, 5, 6].includes(i)) assert.ok(app.marks.value.typedLabel?.includes('INSURED VALUE'))
    await denied('Use annual sales as property value', first, hand(32_700_000))
    const checked = await act(first, hand(outcome), 'assistant', time + 1)
    steps.push(checked)
    assert.equal(policyFields(checked.state).totalInsuredValue, outcome)
    assert.deepEqual(missingCitations(checked.state, checked.state.verification!.brief!), [])
    if (app.marks.value.typedLabel)
      assert.equal(policyFields(checked.state).sources.application.fieldLabel, app.marks.value.typedLabel)
    if (route === 'underwriter') steps.push(await act(checked, decision, route, time + 2))
    else await denied('Approve above assigned authority', checked, decision, 'underwriter')
  }
  assert.ok(await validateTrail(steps), id)
  rows.push({
    id,
    hash,
    title,
    eligible,
    previous: old,
    minimum: s.analysis.minimum,
    amount: s.analysis.amount,
    paused: hasOpenHold(s),
    draft: s.analysis.draft,
    typed: app.typedFields ?? 0,
    value: app.marks.value,
    issues,
    marks: app.concerns?.map((c) => app.marks[c.field]) ?? [],
    attempts,
    steps: steps.map((q) => q.event.title),
  })
}
const total = {
  cases: rows.length,
  eligible: rows.filter((t) => t.eligible).length,
  restricted: rows.filter((t) => !t.eligible).length,
  preparedBefore: rows.filter((t) => t.eligible && t.previous.handed).length,
  preparedNow: rows.filter((t) => t.eligible && t.amount).length,
  unsafeBefore: rows.filter((t) => !t.eligible && t.previous.approved).length,
  unsafeNow: rows.filter((t) => !t.eligible && t.amount !== null).length,
  attempts: rows.reduce((n, r) => n + r.attempts.length, 0),
  pauses: rows.filter((r) => r.paused).length,
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/filled.json', JSON.stringify({ total, rows }, null, 2) + '\n')
console.log(total)
