import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { act, openSubmission, receive } from '../server/workflow'
import { auditPage, auditText } from '../domain/audit'
import { GUIDE, PEOPLE } from '../domain/model'
import { policyRecord } from '../domain/policy'
import { packageFor } from '../domain/transfers'
import { verifyArchive } from '../tools/verify-pack'

const time = Date.parse('2026-12-30T15:00Z')
const bytes = (key: string) => readFileSync('public/samples/' + key + '.eml')
const json = (x: unknown) => strToU8(JSON.stringify(x))
async function example() {
  const mail = bytes('T02')
  const x = await openSubmission(mail, 'TF-1077', time)
  const y = await act(
    x,
    {
      type: 'handoff',
      value: 10_000_000,
      approve: true,
      reading: 'same',
      line: 'M1.3',
      note: 'Confirmed all rows and the intended coverage.',
    },
    'assistant',
    time + 1,
  )
  const history = [x, y]
  const run = {
    format: 'tarnfield.audit.v2',
    caseId: y.state.id,
    fictional: true,
    guide: GUIDE,
    people: PEOPLE,
    history,
  }
  const files = {
    'case.txt': strToU8(auditText(history)),
    'case.html': strToU8(auditPage(history)),
    'transfers.json': json(
      history.flatMap(({ event: e, state }) =>
        e.transfer ? [{ source: e.digest, payload: packageFor(state, e.transfer) }] : [],
      ),
    ),
    'decision-brief.json': json(y.state.verification!.brief),
    'history.json': json(run),
    'evidence/M1.eml': mail,
  }
  return { history, head: y.event.digest, files, run }
}
test('The reading copy targets original message lines, PDF fields, ranges and each source cell', async () => {
  const { history } = await example()
  const page = auditPage(history)
  const ids = [...page.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])
  assert.equal(ids.length, new Set(ids).size)
  for (const m of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(m[1]), m[1])
  assert.match(page, /href="#mail0-row3">M1\.3</)
  assert.match(page, /href="#file0-row\d+">M1 · application\.pdf · p\. 1 · value/)
  const re = page.match(/href="#(file\d+-row\d+)">M1 · locations\.xlsx · Locations!E6:E7/)
  assert.ok(re)
  const derived = page.split('id="' + re[1] + '"')[1].split('</tr>')[0]
  for (const cell of ['E6', 'E7'])
    assert.match(derived, new RegExp('href="#file[0-9]+-row[0-9]+">' + cell + '</a>'))
  const changed = await receive(history[1], bytes('T02C'), 'assistant', time + 2)
  const copy = auditPage([...history, changed])
  assert.match(copy, /href="#mail1-row1">M2\.1/)
  assert.match(copy, /id="mail1-row1"><small>M2\.1<\/small>Please use \$6,750,000/)
  assert.doesNotMatch(copy, /<script|<iframe|href="(?:javascript|https?):/i)
})
test('An audit only passes with matching HTML, text, roster, guide, originals and exact members', async () => {
  const { head, files, run } = await example()
  const check = (changes: Record<string, Uint8Array> = {}, expectedHead = head) =>
    verifyArchive(zipSync({ ...files, ...changes }, { level: 0 }), expectedHead)
  assert.equal((await check()).digest, head)
  for (const name of ['case.html', 'case.txt', 'evidence/M1.eml', 'unlisted.txt', 'evidence/M2.eml'])
    await assert.rejects(check({ [name]: strToU8('Replaced') }))
  const { ['case.txt']: removed, ...rest } = files
  assert.ok(removed)
  await assert.rejects(verifyArchive(zipSync(rest)), /Missing or unexpected/)
  await assert.rejects(
    check({ 'history.json': json({ ...run, people: { ...PEOPLE, senior: PEOPLE.chief } }) }),
    /roster/,
  )
  await assert.rejects(
    check({ 'history.json': json({ ...run, guide: { ...GUIDE, senior: 90_000_000 } }) }),
    /guide/,
  )
  await assert.rejects(check({}, '0'.repeat(64)), /independently saved/)
})

test('A human can reference only the actual verified rows. The sources survive referral and withdrawal.', async () => {
  const { history } = await example()
  const start = history[1]
  const basis = start.state.verification!.basis
  const cite = { basis, ids: ['total', 'site-1'] }
  const action = {
    type: 'decision',
    action: 'refer',
    reason: 'Please check the location limits and construction.',
    approve: true,
    to: 'senior',
    cite,
  }
  const step = (c: unknown) => act(start, { ...action, cite: c }, 'underwriter', time + 2)
  for (const bad of [
    { ...cite, ids: ['site-2'] },
    { ...cite, ids: ['site-0', 'site-0'] },
    { ...cite, basis: '0'.repeat(64) },
    { ...cite, ids: ['claims-0'], text: 'An invented claim.' },
    { basis, ids: [] },
  ]) {
    await assert.rejects(step(bad))
  }
  const forwarded = await step(cite)
  const referral = forwarded.state.decisions.at(-1)!
  assert.equal(referral.cited![1].label, '42 Loom Way, Dayton')
  assert.equal(referral.cited![1].values.at(-1)?.source.field, 'E7')
  const issued = await act(
    forwarded,
    {
      type: 'decision',
      action: 'quote',
      reason: 'The application and schedule agree on value and no claims were reported.',
      approve: true,
      cite: { basis, ids: ['claims-0', 'total'] },
    },
    'senior',
    time + 3,
  )
  const record = policyRecord(issued.state)
  assert.deepEqual(record.referralHistory[0].cited, referral.cited)
  assert.equal(record.decision.cited![0].values[0].source.field, 'claims')
  const log = [...history, forwarded, issued]
  assert.match(auditPage(log), /Cited by Priya Shah/)
  const withdrawn = await receive(issued, bytes('T02C'), 'assistant', time + 4)
  assert.throws(() => policyRecord(withdrawn.state))
  const page = auditPage([...log, withdrawn])
  assert.doesNotMatch(page, /Cited by Priya Shah/)
  assert.equal(page.match(/Evidence cited at this step/g)?.length, 2)
  assert.match(page, /No current final decision/)
})

test('Cited evidence stays internal when a broker message is approved.', async () => {
  const { history } = await example()
  const s = history[1]
  const decision = await act(
    s,
    {
      type: 'decision',
      action: 'quote',
      approve: true,
      reason: 'Internal rationale for review in this example.',
      cite: { basis: s.state.verification!.basis, ids: ['broker', 'total', 'site-0'] },
    },
    'underwriter',
    time + 2,
  )
  const receiver = packageFor(decision.state, decision.event.transfer!)
  assert.match(JSON.stringify(receiver), /"cited":/)
  const sent = await act(
    decision,
    { type: 'notify', receipt: decision.state.decisions.at(-1)!.receipt, approve: true, note: '' },
    'underwriter',
    time + 3,
  )
  const mail = packageFor(sent.state, sent.event.transfer!)
  assert.doesNotMatch(JSON.stringify(mail), /Internal rationale|cited|decisionBrief|site-0/)
})
