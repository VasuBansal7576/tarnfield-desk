/** Independent ReportLab + XlsxWriter input, verified through the same MIME path
 * as uploads. This set checks resolution and attribution, not calibrated frequency. */
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import deck from '../tests/fixtures/outside.json'
import before from '../tests/fixtures/outside-first.json'
import { openSubmission, act } from '../server/workflow'
import { current, DeskError, sha, type Snapshot } from '../domain/model'
import { missingCitations } from '../domain/brief'
const notes: Record<string, RegExp> = {
  identity: /insured name differs/i,
  missing: /needs a positive/i,
  duplicate: /Several fields/i,
  competing: /additional valuation/i,
  fractional: /positive whole/i,
  foreign: /positive whole/i,
  units: /units and currency/i,
  badReserve: /incurred amount differs/i,
  badClaim: /no-loss statement/i,
  nonUSD: /currency and scale/i,
  aside: /instruction above/i,
  blankType: /construction missing/i,
  subtotal: /formula/i,
  cache: /displayed total/i,
  hidden: /hidden location/i,
  tab: /multiple or missing tabs/i,
  unlisted: /additional information beside/i,
  ambiguousHeader: /location table/i,
  expired: /91 days/i,
  short: /history.*incomplete|record is incomplete/i,
  different: /80,000/,
  twoAmounts: /Multiple values next to/i,
}
const store = unzipSync(readFileSync('tests/fixtures/outside.zip'))
const results = []
assert.equal(Object.keys(store).length, deck.length)
for (const item of deck) {
  const bytes = store[item.id + '.eml']
  const snapshot = await openSubmission(bytes, item.id, 1)
  const s = snapshot.state,
    a = s.analysis
  const app = current(s, 'application'),
    grid = current(s, 'schedule'),
    history = current(s, 'history')
  const issues = a.problems.map((p) => ({ code: p.code, title: p.title, detail: p.detail }))
  const prior = before.find((t) => t.id === item.id)!
  assert.equal(prior.authority, item.authority)
  let y: Snapshot | undefined
  try {
    y = await act(
      snapshot,
      {
        type: 'handoff',
        approve: true,
        note: 'Checked the application against the actual schedule.',
        line: 'M1.3',
        reading: 'other',
        value: item.total,
      },
      'assistant',
      2,
    )
  } catch (e) {
    if (!(e instanceof DeskError)) throw e
  }
  const route: string | null = !y ? 'stop' : a.exceptions.length ? 'referral' : a.minimum
  assert.equal(route, item.authority, item.id)
  if (!y) {
    assert.equal(a.amount, null)
    assert.match(
      issues.map((i) => i.title + ' ' + i.detail).join(' '),
      notes[item.test],
      item.id + ' requires a specific explanation',
    )
  } else {
    assert.equal(app!.marks.value.page, 2)
    assert.equal(app!.application!.term, '2027-02-14')
    assert.equal(app!.application!.gl, 1000000)
    assert.equal(app!.application!.aggregate, 4000000)
    assert.equal(app!.application!.sales, 31200000)
    assert.equal(history!.history!.incurred, 7700)
    assert.equal(grid!.sheet!.sites.length, item.sites)
    assert.equal(grid!.sheet!.factor, item.layout === 'GROVE' ? 1000 : 1)
    assert.equal(grid!.sheet!.total, item.total)
    assert.equal(a.amount, item.total)
    assert.deepEqual(missingCitations(y.state, y.state.verification!.brief!), [])
    const decide = (): Promise<Snapshot> =>
      act(
        y!,
        {
          type: 'decision',
          action: 'quote',
          reason: 'The reviewer considered the limits and the loss report.',
          approve: true,
        },
        'underwriter',
        3,
      )
    if (route === 'underwriter') assert.equal((await decide()).state.stage, 'quoted')
    else await assert.rejects(decide(), DeskError)
  }
  results.push({
    ...item,
    hash: await sha(bytes),
    route,
    issues,
    prior: prior.route,
    priorIssues: prior.issue,
    amount: a.amount,
    app: app?.marks?.value,
    insured: a.insured,
    worksheet: grid?.sheet?.title,
    cell: grid?.sheet?.totalRef,
    sourceUnits: grid?.sheet?.factor,
  })
}
const ready = results.filter((r) => r.authority !== 'stop')
const total = {
  files: results.length,
  ready: ready.length,
  restricted: results.length - ready.length,
  usedBefore: ready.filter((r) => r.authority === r.prior).length,
  usedNow: ready.filter((r) => r.route === r.authority).length,
  unsafeBefore: results.filter((r) => r.authority === 'stop' && r.prior !== 'stop').length,
  unsafeNow: results.filter((r) => r.authority === 'stop' && r.route !== 'stop').length,
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/outside.json', JSON.stringify({ total, results }, null, 2) + '\n')
console.log(total)
