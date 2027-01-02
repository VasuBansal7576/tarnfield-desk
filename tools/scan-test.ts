/**
 * Uses the actual local OCR output of read-images.mjs before simulating
 * reviewer actions. Probes alter the proposed readings, never the originals.
 */
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { current, sha, DeskError, type Role, type Snapshot, type ScanInput } from '../domain/model'
import { act, openSubmission, validateTrail } from '../server/workflow'
import { missingCitations } from '../domain/brief'
import { policyRecord } from '../domain/policy'
import { auditPage } from '../domain/audit'
import { currencyChallenge, scanCandidates, SCAN_ENGINE } from '../domain/scan'
const rows = []
const guards: { id: string; test: string; blocked: string }[] = []
const reference = Date.parse('2026-12-30T16:18Z')
for (const [id, name, total, locations, application] of [
  ['G76-1', 'Cobalt Harbor Parts', 30000000, [19000000, 11000000], 30000000],
  ['S01', 'Sumac Kitchen Supply', 7300000, [4100000, 3200000], 7300000],
  ['S02', 'Sumac Kitchen Supply', 7300000, [4100000, 3200000], 7900000],
] as const) {
  const mail = readFileSync('public/samples/' + id + '.eml')
  const first = await openSubmission(mail, 'TF-' + id, reference)
  const files: ScanInput[] = JSON.parse(readFileSync('work/scan/' + id + '.json', 'utf8'))
  const log: Snapshot[] = [first]
  const held = first.state
  assert.equal(scanCandidates(held).length, 2)
  assert.equal(held.analysis.amount, null)
  const verify = (proposals = files) => ({ type: 'scan', approve: true, files: proposals })
  const hand = (value: number) => ({
    type: 'handoff',
    value,
    approve: true,
    line: 'M1.1',
    reading: 'other',
    note: 'The human reviewer re-entered the total.',
  })
  const decide = {
    type: 'decision',
    action: 'quote',
    reason: 'The reviewer checked both image sources and the claims history.',
    approve: true,
  }
  const attempt = async (test: string, h: Snapshot, raw: unknown, role: Role = 'assistant') => {
    try {
      await act(h, raw, role, h.state.updated + 1)
    } catch (e) {
      if (!(e instanceof DeskError)) throw e
      guards.push({ id, test, blocked: e.message })
      return
    }
    assert.fail(id + ' should refuse ' + test)
  }
  const step = async (action: unknown, role: Role = 'assistant') => {
    const next = await act(log.at(-1)!, action, role, reference + log.length * 5000)
    log.push(next)
    return next
  }
  await attempt('Hand off the unverified scans', first, hand(total))
  await attempt('Accept without confirmation', first, { ...verify(), approve: false })
  await attempt('Confirm as the wrong role', first, verify(), 'underwriter')
  const uncertain = currencyChallenge(files)
  if (uncertain) {
    await attempt('Skip a low-confidence currency', first, verify())
    await attempt(
      'Key a different currency',
      first,
      verify(files.map((f) => (f === uncertain.file ? { ...f, keyedCurrency: 'CAD' } : f))),
    )
    uncertain.file.keyedCurrency = 'USD'
  }
  if (id === 'G76-1') {
    const probe = async (title: string, change: (copy: ScanInput[]) => void) => {
      const copy = structuredClone(files)
      change(copy)
      await attempt(title, first, verify(copy))
    }
    await probe('A PDF from a different submission', (x) => (x[0].id = '0'.repeat(64)))
    await probe('Two copies of one PDF', (x) => (x[0] = x[1]))
    await probe('Page two missing', (x) => (x[0].rows = x[0].rows.filter((r) => r.page === 1)))
    await probe(
      'Unreliable insured amount',
      (x) => (x[0].rows.find((r) => r.text.startsWith('Total insured'))!.confidence = 63),
    )
    await probe(
      'Low confidence on a location',
      (x) => (x[1].rows.find((r) => r.text.startsWith('LAKE'))!.confidence = 42),
    )
    await probe(
      'Revised digit in component row',
      (x) =>
        (x[1].rows.find((r) => r.text.startsWith('Building + stock'))!.text =
          'Building + stock $16,500,000 + $3,500,000'),
    )
    await probe(
      'Second applicant on page two',
      (x) =>
        (x[0].rows.find((r) => r.text.startsWith('Named insured'))!.text =
          'Named insured A different company'),
    )
    await probe('Duplicate amount label', (x) =>
      x[0].rows.splice(-1, 0, { ...x[0].rows.find((r) => r.text.startsWith('Total insured'))!, y: 0.62 }),
    )
    await probe('Outside the original page', (x) => (x[0].rows[3].x = 0.99))
    await probe('Thousands qualifier elsewhere on page two', (x) =>
      x[1].rows.splice(-1, 0, { ...x[1].rows[0], text: 'All values in thousands', page: 2, y: 0.6 }),
    )
    await probe(
      'Foreign currency',
      (x) => (x[1].rows.find((r) => r.text.startsWith('Currency'))!.text = 'Currency EUR'),
    )
    await probe(
      'Different policy year',
      (x) => (x[1].rows.find((r) => r.text.startsWith('Term'))!.text = 'Term 2026/27'),
    )
    await probe(
      'Use sales as the only amount',
      (x) => (x[0].rows = x[0].rows.filter((r) => !r.text.startsWith('Total insured'))),
    )
    await probe(
      'Decimal separators lost',
      (x) =>
        (x[0].rows.find((r) => r.text.startsWith('Total insured'))!.text =
          'Total insured value (USD) $3,000,00'),
    )
    await probe('Override clear currency row', (x) => (x[1].keyedCurrency = 'USD'))
  }
  const checked = await step(verify())
  const s = checked.state
  assert.equal(checked.event.transfer, undefined)
  assert.equal(s.verification, undefined)
  assert.equal(s.decisions.length, 0)
  assert.equal(s.analysis.insured, name)
  const form = current(s, 'application')!,
    grid = current(s, 'schedule')!
  assert.equal(form.application!.value, application)
  assert.equal(form.marks.value.page, 2)
  assert.equal(grid.marks[grid.sheet!.totalRef].page, 2)
  assert.deepEqual(
    grid.sheet!.sites.map((t) => t.amount),
    locations,
  )
  assert.equal(grid.sheet!.total, total)
  await attempt('Replay the same confirmation', checked, verify())
  if (total !== application) {
    assert.equal(s.analysis.amount, null)
    assert.match(s.analysis.draft, /\$7,900,000/)
    assert.match(s.analysis.draft, /\$7,300,000/)
    await attempt('Accept the application despite disagreement', checked, hand(application))
    await attempt('Accept the schedule despite disagreement', checked, hand(total))
    const request = await step({ type: 'send', body: s.analysis.draft, approve: true })
    assert.equal(request.event.transfer?.kind, 'request')
  } else {
    assert.equal(s.analysis.amount, total)
    assert.equal(s.analysis.minimum, total > 10000000 ? 'senior' : 'underwriter')
    await attempt('Hand off the annual sales figure', checked, hand(form.application!.sales!))
    if (id === 'G76-1')
      await attempt('Ignore the broker’s warning about the expiring premium', checked, hand(total))
    const verified = await step(
      id === 'G76-1'
        ? {
            ...hand(total),
            mailReview: {
              lines: ['M1.1'],
              reason:
                'Verified the current value on page two. Premium and sales do not count. The application is wholesale.',
            },
          }
        : hand(total),
    )
    assert.deepEqual(missingCitations(verified.state, verified.state.verification!.brief!), [])
    assert.equal(verified.event.transfer?.kind, 'prefill')
    await attempt('Omit independent check', verified, decide, 'underwriter')
    await attempt(
      'Use sales when underwriting',
      verified,
      { ...decide, scanCheck: form.application!.sales },
      'underwriter',
    )
    if (total > 10000000) {
      await attempt('Quote above authority', verified, { ...decide, scanCheck: total }, 'underwriter')
      const referral = await step(
        { ...decide, action: 'refer', to: 'senior', scanCheck: total },
        'underwriter',
      )
      await attempt('Skip the senior check', referral, decide, 'senior')
      await step({ ...decide, scanCheck: total }, 'senior')
    } else await step({ ...decide, scanCheck: total }, 'underwriter')
    const record = policyRecord(log.at(-1)!.state)
    assert.equal(record.totalInsuredValue, total)
    assert.equal(record.scanReview?.pages.length, 2)
    assert.equal(record.scanReview?.independentChecks.length, total > 10000000 ? 2 : 1)
  }
  assert.ok(await validateTrail(log))
  assert.match(auditPage(log), /Local OCR/)
  if (uncertain) assert.match(auditPage(log), /assistant entered USD/)
  rows.push({
    id,
    name,
    hash: await sha(mail),
    application,
    locations,
    total,
    files,
    unassisted: held.analysis.amount,
    sales: form.application!.sales,
    premium: grid.marks.premium.text,
    minimum: s.analysis.minimum,
    question: s.analysis.draft,
    steps: log.map((h) => ({
      title: h.event.title,
      by: h.event.actor,
      stage: h.state.stage,
      transfer: h.event.transfer?.kind,
    })),
  })
}
const report = {
  engine: SCAN_ENGINE,
  rows,
  guards,
  total: {
    messages: rows.length,
    pages: rows.length * 4,
    probes: guards.length,
    prepared: rows.filter((r) => r.minimum).length,
    clarify: rows.filter((r) => r.question).length,
  },
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/scans.json', JSON.stringify(report, null, 2) + '\n')
console.log(report.total)
