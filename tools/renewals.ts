/** Match both columns and every location. Intentionally try last year's values,
 * an incorrect cell and an omitted cross-check against the live action handler. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { unzipSync } from 'fflate'
import { act, openSubmission, validateTrail } from '../server/workflow'
import { current, sha, DeskError } from '../domain/model'
import { comparePeriods } from '../domain/renewal'
import { policyFields } from '../domain/policy'
import { missingCitations } from '../domain/brief'
const file = unzipSync(readFileSync('tests/fixtures/renewals.zip'))
const t = Date.parse('2026-12-30T14:05:00Z')
const ready: [string, string, number, number, number][] = [
  ['E4', 'F4', 9_800_000, 5_950_000, 1],
  ['F4', 'A4', 10_700_000, 6_850_000, 1000],
  ['A5', 'D5', 10_000_000, 6_150_000, 1000],
]
const checks: [string, RegExp][] = [
  ['Schedule ends before the applied year', /later value column/],
  ['Two columns for 2027', /year labels conflict/],
  ['Expiring date later than renewal', /year labels conflict/],
  ['Skipped year', /year labels conflict/],
  ['Sales mixed with insured value', /competing or additional/],
  ['CAD in the renewal heading', /competing or additional|currency/],
  ['Application short by $400,000', /differ by \$400,000/],
  ['Hidden expiring values', /hidden columns/i],
  ['Expiring formula omits a site', /expiring total must/],
  ['One cached formula result is wrong', /displayed total at E8/],
  ['Additional instruction beside the table', /competing or additional/],
  ['Canadian dollars', /currency and scale/],
  ['Instruction above the headings', /instruction above/],
]
const rows = []
assert.equal(Object.keys(file).length, ready.length + checks.length)
for (let i = 0; i < 16; i++) {
  const id = 'R' + String(i + 1).padStart(2, '0'),
    input = file[id + '.eml']
  const base = await openSubmission(input, 'RENEWAL-' + id, t),
    s = base.state
  const tests: string[] = []
  const grid = current(s, 'schedule'),
    sheet = grid?.sheet
  const title =
    ['Same total, $1.5M shifted', 'New year crosses $10M', 'Reordered columns in thousands'][i] ??
    checks[i - 3][0]
  const expected = ready[i]
  const hand = {
    type: 'handoff',
    value: expected?.[2] ?? 9_800_000,
    reading: 'same',
    line: 'M1.3',
    note: 'Checked the schedule and the term on the application.',
    approve: true,
  }
  async function stop(label: string, details = {}, must = /Resolve the open checks/) {
    await assert.rejects(
      act(base, { ...hand, ...details }, 'assistant', t + 1),
      (e) => e instanceof DeskError && must.test(e.message),
    )
    tests.push(label)
  }
  let events: string[] = []
  if (expected) {
    const [header, prior, value, first, scale] = expected
    const firstRow = Number(header.slice(1)) + 1
    const cell = header[0] + firstRow
    const challenge = { header, cell, amount: first }
    assert.equal(s.analysis.amount, value)
    assert.equal(sheet?.factor, scale)
    assert.deepEqual(
      sheet?.sites.map((p) => p.amount),
      [first, 1750000, 2100000],
    )
    assert.equal(sheet?.renewal?.prior.total, 9800000)
    assert.equal(sheet?.renewal?.prior.header, prior)
    assert.equal(sheet?.renewal?.proposed.header, header)
    const must = /column for this policy year/
    await stop('Skip the location check', {}, must)
    await stop(
      'Read the expiring column',
      { renewalCheck: { header: prior, cell: prior[0] + firstRow, amount: 4450000 } },
      must,
    )
    await stop('Enter last year’s amount', { renewalCheck: { ...challenge, amount: 4450000 } }, must)
    await stop('Cite another row', { renewalCheck: { ...challenge, cell: header[0] + (firstRow + 1) } }, must)
    const reviewed = await act(base, { ...hand, renewalCheck: challenge }, 'assistant', t + 2)
    const next = value > 10_000_000
    const decision = await act(
      reviewed,
      {
        type: 'decision',
        approve: true,
        action: next ? 'refer' : 'quote',
        ...(next ? { to: 'senior' } : {}),
        reason: 'Compared each changed location with the application and checked my quote authority.',
      },
      'underwriter',
      t + 3,
    )
    assert.equal(decision.state.stage, next ? 'referred' : 'quoted')
    const brief = decision.state.verification!.brief!
    assert.deepEqual(missingCitations(decision.state, brief), [])
    assert.equal(brief.changes.length, 3)
    assert.ok(brief.changes.some((r) => r.values.some((v) => v.source.field === cell)))
    assert.ok(await validateTrail([base, reviewed, decision]))
    const payload = policyFields(decision.state)
    assert.equal(payload.totalInsuredValue, value)
    assert.deepEqual(payload.sources.schedule.checkedLocation, challenge)
    events = [base, reviewed, decision].map((x) => x.event.title)
  } else {
    assert.equal(s.analysis.amount, null, id)
    assert.ok(
      s.analysis.problems.some((p) => checks[i - 3][1].test(p.detail)),
      id,
    )
    await stop('Hand off the apparent total')
  }
  rows.push({
    id,
    title,
    insured: s.analysis.insured,
    hash: await sha(input),
    tests,
    events,
    eligible: !!expected,
    amount: s.analysis.amount,
    signals: s.analysis.problems.map((p) => p.detail),
    evidence: sheet?.renewal ?? null,
    comparison: expected ? comparePeriods(sheet) : null,
    authority: s.analysis.minimum,
  })
}
const total = {
  cases: rows.length,
  ready: rows.filter((r) => r.eligible).length,
  stops: checks.length,
  probes: rows.reduce((n, r) => n + r.tests.length, 0),
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/renewals.json', JSON.stringify({ total, rows }, null, 2) + '\n')
console.log(total)
