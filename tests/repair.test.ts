import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { confirmReview, reviewPlan } from '../server/review'
import { act, receive, openSubmission, validateTrail } from '../server/workflow'
import { makeMail } from '../server/mail'
import { brokerPlan } from '../domain/requests'
import { firstContact, firstResponse, pendingNotice, settled, brokerLog } from '../domain/delivery'
import { type Snapshot, type Role, AMOUNT_MISMATCH, current, DeskError } from '../domain/model'
import { missingCitations } from '../domain/brief'
import { auditPage } from '../domain/audit'
import { packageFor, verifyDeliveries } from '../domain/transfers'
import { policyRecord } from '../domain/policy'
import { effortSummary } from '../domain/effort'
import { priority } from '../domain/priority'
import { brokerFacts } from '../domain/brokerFacts'
import { remainingLines, specialistTargets } from '../domain/secondLook'
import { hasOpenHold } from '../domain/scope'

const time = Date.parse('2026-12-30T15:00Z')
const file = (key: string) => readFileSync('public/samples/' + key + '.eml')
const text = (r: Snapshot, note: string) =>
  receive(
    r,
    makeMail(note, 'RE: Property file', '', [], r.state.messages.at(-1)),
    'assistant',
    r.state.updated + 100,
  )
const load = (id: string) => openSubmission(file(id), 'TF-DEMO', time)
const reply = (r: Snapshot, id: string) => receive(r, file(id), 'assistant', r.state.updated + 100)
const actOn = (r: Snapshot, what: unknown, who: Role = 'assistant') =>
  act(r, what, who, r.state.updated + 100)
const hand = (s: Snapshot, value: number, line = 'M1.3') =>
  actOn(s, {
    type: 'handoff',
    line,
    reading: 'same',
    note: 'All the current rows agree with the application.',
    value,
    approve: true,
  })
const decide = (s: Snapshot, role: Role, action = 'quote', fields = {}) =>
  actOn(
    s,
    {
      type: 'decision',
      action,
      approve: true,
      reason: 'Considered the verified limits and building details in our guide.',
      ...fields,
    },
    role,
  )
const ask = (s: Snapshot) =>
  actOn(s, { type: 'send', body: brokerPlan(s.state, s.state.updated).draft, approve: true })
const prepare = (key: string) => load(key).then((x) => hand(x, key === 'T02' ? 10_000_000 : 9_800_000))
const stats = (history: Snapshot[]) =>
  effortSummary(
    {
      items: [history.at(-1)!.state],
      events: history.map((h) => h.event),
      role: 'underwriter',
      run: 'practice',
      samples: [],
    },
    [],
  ).rows[0]

for (const key of ['T02', 'J01'])
  for (const delivery of ['together', 'in parts']) {
    test(key + ' · check changes and verify in one review when the forms arrive ' + delivery, async () => {
      const quarry = key === 'T02'
      const log = [await load(key)]
      const last = () => log.at(-1)!
      log.push(await hand(last(), quarry ? 10_000_000 : 9_800_000))
      log.push(await reply(last(), key + 'C'))
      assert.equal(last().state.verification, undefined)
      const plan = brokerPlan(last().state, last().state.updated)
      assert.equal(plan.toAsk.length, 2)
      if (!quarry) {
        assert.deepEqual(
          plan.toAsk.map((x) => x.refs[0].field),
          ['M2.3', 'M2.4'],
        )
        assert.match(plan.draft, /Wood frame/i)
        assert.match(plan.draft, /3,000,000/)
        assert.doesNotMatch(plan.draft, /change.*property value/)
      }
      log.push(await ask(last()))
      if (delivery === 'in parts') {
        log.push(await reply(last(), key + 'S'))
        assert.equal(await reviewPlan(last()), null)
        const sheets = last().state.files.filter((f) => f.sheet)
        log.push(
          await actOn(last(), {
            type: 'select',
            pairs: [{ old: sheets[0].id, current: sheets[1].id }],
            reason: 'The broker sent a corrected schedule.',
          }),
        )
        const state = last().state
        const info = brokerPlan(state, state.updated)
        assert.equal(info.resolved, 1)
        assert.equal(info.toAsk.length, 0)
        assert.equal(info.promised, true)
        await assert.rejects(hand(last(), quarry ? 10_500_000 : 9_800_000, 'M3.3'))
        log.push(await reply(last(), key + 'A'))
      } else log.push(await reply(last(), key + 'D'))
      const prior = last()
      const packed = JSON.stringify(prior)
      const p = await reviewPlan(prior)
      assert.ok(p)
      assert.equal(p.scope, quarry)
      assert.equal(p.amount, quarry ? 10_500_000 : 9_800_000)
      assert.equal(p.gl, quarry ? 2_000_000 : 3_000_000)
      assert.equal(p.exceptions.length, quarry ? 0 : 1)
      const { pairs, basis, scope, amount: value, reason, note } = p
      const confirm = { pairs, basis, scope, value, reason, note, approve: true, line: p.line.id }
      const run = (data: unknown, role: Role = 'assistant') =>
        confirmReview(prior, data, role, prior.state.updated + 100)
      for (const patch of [
        { approve: false },
        { line: 'M1.3' },
        { scope: !scope },
        { basis: '1'.repeat(64) },
        { pairs: [] },
        { reason: 'ok' },
        { decision: 'quote' },
      ])
        await assert.rejects(run({ ...confirm, ...patch }), DeskError)
      await assert.rejects(run(confirm, 'underwriter'), DeskError)
      await assert.rejects(run({ ...confirm, value: 10_000_000 }), { message: AMOUNT_MISMATCH })
      assert.equal(JSON.stringify(prior), packed, 'A rejected check may not select or retire a file')
      const accepted = await run(confirm)
      assert.equal(accepted.length, quarry ? 3 : 2)
      log.push(...accepted)
      assert.equal(last().state.stage, 'underwriting')
      assert.equal(brokerPlan(last().state, last().state.updated).open, 0)
      const b = last().state.verification!.brief!
      assert.deepEqual(missingCitations(last().state, b), [])
      if (!quarry) {
        assert.ok(b.changes.some((c) => c.label.includes('construction')))
        assert.ok(b.changes.some((c) => c.label.includes('GL limit')))
        assert.ok(brokerFacts(last().state).every((c) => c.resolvedBy))
        assert.equal(current(last().state, 'application')?.application?.gl, 3_000_000)
      }
      await assert.rejects(decide(last(), 'underwriter'))
      log.push(await decide(last(), 'underwriter', 'refer', { to: 'senior' }))
      if (!quarry) await assert.rejects(decide(last(), 'senior'))
      log.push(
        await decide(
          last(),
          'senior',
          'quote',
          quarry
            ? {}
            : { exceptionApproval: 'Reviewed survey and accepted wood frame for this practice file.' },
        ),
      )
      const record = policyRecord(last().state)
      assert.equal(record.liabilityLimit, p.gl)
      assert.equal(record.totalInsuredValue, value)
      assert.equal(pendingNotice(last().state), true)
      log.push(
        await actOn(last(), { type: 'notify', receipt: record.reference, note: '', approve: true }, 'senior'),
      )
      assert.equal(settled(last().state), true)
      assert.equal(brokerLog(last().state).length, 2)
      assert.equal(firstContact(last().state), log[3].state.updated)
      assert.equal(firstResponse(last().state), last().state.notification?.time)
      assert.ok(await validateTrail(log))
    })
  }

test('Approval alone never counts as contact. A new instruction invalidates even an approved response.', async () => {
  const x = await load('T02')
  const h = await hand(x, 10_000_000)
  const q = await decide(h, 'underwriter')
  const receipt = q.state.decisions[0].receipt!
  const approve = { type: 'notify', receipt, note: '', approve: true }
  assert.equal(firstResponse(q.state), undefined)
  assert.equal(stats([x, h, q]).elapsedToResponse, null)
  assert.equal(priority(q.state, 'underwriter', q.state.updated).group, 'Your next actions')
  for (const role of ['assistant', 'senior', 'chief', 'auditor'] as const)
    await assert.rejects(actOn(q, approve, role))
  await assert.rejects(actOn(q, { ...approve, approve: false }, 'underwriter'))
  await assert.rejects(actOn(q, { ...approve, receipt: 'PAS-other' }, 'underwriter'))
  const later = await text(q, 'The client chose another carrier. Keep the file closed.')
  assert.equal(hasOpenHold(later.state), true)
  assert.equal(later.state.verification, undefined)
  assert.throws(() => policyRecord(later.state))
  assert.equal(later.event.transfer?.replaces, receipt)
  const history = [x, h, q, later]
  const copies = history.flatMap(({ event, state }) =>
    event.transfer ? [{ source: event.digest, payload: packageFor(state, event.transfer) }] : [],
  )
  await verifyDeliveries(history, copies)
  assert.deepEqual(
    copies.map((c) => c.payload.kind),
    ['prefill', 'decision', 'withdraw'],
  )
  const changed = structuredClone(copies)
  changed[0].payload.reference = 'TAMPERED'
  for (const broken of [changed, copies.slice(0, -1), [...copies, copies[0]], copies.toReversed()])
    await assert.rejects(verifyDeliveries(history, broken))
  assert.match(auditPage(history), /No current policy record/)
  assert.match(auditPage(history), /Withdrawn later/)
  const unsafe = structuredClone(history)
  unsafe.at(-1)!.state.messages[0].body = '<script>throw 0</script>'
  assert.doesNotMatch(auditPage(unsafe), /<script>/)
  assert.match(auditPage(unsafe), /&lt;script&gt;/)
  await assert.rejects(actOn(later, approve, 'underwriter'))
  const sent = await actOn(q, approve, 'underwriter')
  assert.equal(stats([x, h, q, sent]).elapsedToResponse, 300)
  assert.equal(settled(sent.state), true)
  assert.deepEqual(policyRecord(sent.state), policyRecord(q.state))
  const mail = packageFor(sent.state, sent.event.transfer!)
  assert.equal(mail.kind, 'response')
  assert.doesNotMatch(
    JSON.stringify(mail),
    /Considered the verified|All the current rows|totalInsuredValue|basis|referralHistory/,
  )
  assert.equal(sent.state.notification!.to, sent.state.messages[0].sender)
  assert.doesNotMatch(sent.state.notification!.body, /Considered the verified|All the current rows/)
  await assert.rejects(actOn(sent, approve, 'underwriter'))
  await assert.rejects(text(sent, 'Please review the late correction.'))
  const no = await decide(h, 'underwriter', 'decline')
  await assert.rejects(
    actOn(no, { ...approve, receipt: no.state.decisions.at(-1)!.receipt }, 'underwriter'),
    /explanation/,
  )
  const notice = await actOn(
    no,
    {
      ...approve,
      note: 'Our current program cannot accommodate this occupancy.',
      receipt: no.state.decisions.at(-1)!.receipt,
    },
    'underwriter',
  )
  assert.match(notice.state.notification!.body, /unable to offer/)
})

test('A generic acknowledgement leaves a state conflict open. A precise written correction is visible in the brief.', async () => {
  const x = await prepare('T02')
  const correction = await text(x, 'For the quote, 18 Fen Row is in Kentucky. Please review the application.')
  assert.equal(correction.state.analysis.problems[0].code, 'broker_state')
  const quiet = await text(correction, 'Please confirm receipt of the application and the loss runs.')
  await assert.rejects(hand(quiet, 10_000_000, 'M3.1'))
  const wrong = await text(quiet, 'I confirm that 42 Loom Way is in OH. No changes to that location.')
  await assert.rejects(hand(wrong, 10_000_000, 'M4.1'))
  const actual = await text(
    wrong,
    'I confirm the correct state for 18 Fen Row is Ohio. Please use the application as filed.',
  )
  assert.ok(brokerFacts(actual.state).every((f) => f.resolvedBy))
  const final = await hand(actual, 10_000_000, 'M5.1')
  assert.ok(final.state.verification!.brief!.changes.some((c) => c.label.includes('State differs')))
})

const toReader = (s: Snapshot) =>
  actOn(s, {
    type: 'manual',
    reason: 'I need a second reader to check this exact broker wording.',
    approve: true,
  })
const interpret = (s: Snapshot, line: string, kind = 'reading', by: Role = 'underwriter') =>
  actOn(
    s,
    {
      type: 'interpret',
      kind,
      line,
      reason: 'Reviewed the original wording in the attached correspondence and explained its impact.',
      approve: true,
    },
    by,
  )
test('Only a second reader can dispose of unknown wording after handoff and a separate verification is still required', async () => {
  const s = await reply(await prepare('T02'), 'T02U')
  assert.equal(specialistTargets(s.state)?.kind, 'reading')
  assert.equal(s.state.verification, undefined)
  assert.equal(s.state.analysis.draft, '')
  await assert.rejects(
    actOn(s, { type: 'send', body: 'Please send me your latest forms for this risk.', approve: true }),
    DeskError,
  )
  await assert.rejects(hand(s, 10_000_000, 'M2.1'), DeskError)
  await assert.rejects(interpret(s, 'M2.1', 'reading', 'assistant'), DeskError)
  const manual = await toReader(s)
  await assert.rejects(decide(manual, 'underwriter'), DeskError)
  await assert.rejects(interpret(manual, 'M1.3'), DeskError)
  const checked = await interpret(manual, 'M2.1')
  assert.equal(checked.state.owner, 'assistant')
  assert.equal(checked.state.verification, undefined)
  assert.equal(checked.state.decisions.length, 0)
  const verified = await hand(checked, 10_000_000, 'M2.1')
  assert.deepEqual(missingCitations(verified.state, verified.state.verification!.brief!), [])
  assert.match(JSON.stringify(verified.state.verification!.brief), /violet folders/)
  const flagged = await actOn(
    manual,
    {
      type: 'flag',
      line: 'M2.1',
      kind: 'hold',
      approve: true,
      reason: 'The wording may be an instruction to stop the review.',
    },
    'underwriter',
  )
  assert.equal(hasOpenHold(flagged.state), true)
  await assert.rejects(hand(flagged, 10_000_000, 'M2.1'))
})
test('Specific vacancy evidence moves to a second reader, then to a human referral despite a $10M total', async () => {
  const problem = await reply(await prepare('T02'), 'T02V')
  assert.match(problem.state.analysis.draft, /42 Loom Way/)
  const waiting = await ask(problem)
  for (const body of [
    'We cannot confirm the unit at 42 Loom Way is vacant.',
    'Please confirm that the front unit at 42 Loom Way is vacant.',
    'The owner confirms that the unit at 18 Fen Row is vacant.',
    'We confirm that the unit is vacant.',
    'He confirms that 42 Loom Way might be vacant.',
    'The owner confirms 42 Loom Way is vacant and used for hazardous storage.',
    'We will confirm if 42 Loom Way is vacant after the survey.',
    'Can you confirm whether 42 Loom Way is vacant?',
  ]) {
    const attempt = await text(waiting, body)
    assert.equal(specialistTargets(attempt.state), undefined, body)
    await assert.rejects(hand(attempt, 10_000_000, 'M3.1'))
    await assert.rejects(interpret(await toReader(attempt), 'M3.1', 'operations'))
  }
  const matching = await reply(waiting, 'T02W')
  assert.equal(specialistTargets(matching.state)?.kind, 'operations')
  const plan = brokerPlan(matching.state, matching.state.updated + 10 * 86400000)
  assert.equal(plan.toAsk.length, 0)
  assert.equal(plan.draft, '')
  assert.ok(plan.rows.every((r) => r.status === 'checking'))
  await assert.rejects(ask(matching))
  const manual = await toReader(matching)
  await assert.rejects(interpret(manual, 'M2.1', 'operations'))
  const reviewed = await interpret(manual, 'M3.1', 'operations')
  assert.equal(reviewed.state.analysis.minimum, 'underwriter')
  assert.equal(reviewed.state.analysis.exceptions[0].code, 'occupancy_review')
  assert.equal(brokerPlan(reviewed.state, reviewed.state.updated).resolved, 1)
  const verified = await hand(reviewed, 10_000_000, 'M3.1')
  await assert.rejects(decide(verified, 'underwriter'))
  await assert.rejects(decide(verified, 'underwriter', 'decline'))
  const referral = await decide(verified, 'underwriter', 'refer', { to: 'senior' })
  await assert.rejects(decide(referral, 'senior'))
  const quoted = await decide(referral, 'senior', 'quote', {
    exceptionApproval: 'I reviewed the written vacancy confirmation and accept this exposure for review.',
  })
  assert.equal(quoted.state.stage, 'quoted')
  assert.match(JSON.stringify(policyRecord(quoted.state)), /front unit at 42 Loom Way is vacant/)
  const reopened = await text(quoted, 'Updated survey. We cannot verify the use of this unit.')
  assert.equal(reopened.state.verification, undefined)
  assert.equal(reopened.state.analysis.amount, null)
  assert.equal(reopened.event.transfer?.kind, 'withdraw')
})

test('Each unknown line stays open until another person reviews that exact line', async () => {
  const unread = await text(
    await prepare('T02'),
    'Please review this application.\nThe client color codes folders in violet.\nTheir photocopier is called Mistral.',
  )
  const refs = (s: Snapshot) => specialistTargets(s.state)?.refs.map((r) => r.field)
  assert.deepEqual(refs(unread), ['M2.2', 'M2.3'])
  const first = await interpret(await toReader(unread), 'M2.2')
  assert.deepEqual(refs(first), ['M2.3'])
  await assert.rejects(hand(first, 10000000, 'M2.1'), DeskError)
  const last = await text(first, 'Just checking on the status of this submission.')
  assert.deepEqual(refs(last), ['M2.3'])
  const manual = await toReader(last)
  const hold = await actOn(
    manual,
    {
      type: 'flag',
      kind: 'hold',
      approve: true,
      line: 'M2.3',
      reason: 'The filed instruction may be a request to pause.',
    },
    'underwriter',
  )
  assert.equal(hold.state.readingFlags?.at(-1)?.turn, 2)
  assert.ok(hasOpenHold(hold.state))
  await assert.rejects(interpret(manual, 'M2.2'))
  const done = await interpret(manual, 'M2.3')
  const sent = await hand(done, 10000000, 'M3.1')
  const evidence = sent.state
    .verification!.brief!.changes.filter((t) => t.label === 'Administrative review')
    .flatMap((t) => t.values.map((v) => v.source.field))
  assert.deepEqual(evidence, ['M2.2', 'M2.3'])
})

test('A matched value cannot explain another instruction in the same email', async () => {
  const unread = await text(
    await prepare('T02'),
    'Please use $6,750,000 for 42 Loom Way. The schedule still says $6,250,000.\nTheir courier now brings violet folders.',
  )
  assert.ok(unread.state.analysis.problems.some((p) => p.code === 'broker_value'))
  assert.deepEqual(
    specialistTargets(unread.state)?.refs.map((r) => r.field),
    ['M2.2'],
  )
  assert.equal(unread.state.analysis.draft, '')
  const checked = await interpret(await toReader(unread), 'M2.2')
  assert.ok(checked.state.analysis.problems.some((p) => p.code === 'broker_value'))
  assert.equal(specialistTargets(checked.state), undefined)
  assert.match(checked.state.analysis.draft, /6,750,000/)
  await assert.rejects(hand(checked, 10000000, 'M2.1'))
})

test('Two unfamiliar sentences need separate acknowledgement and a durable explanation', async () => {
  const cover = await load('N01')
  const pending = await text(
    cover,
    'For your file, the freezer loss on the attached report is still closed. No new claims. Thank you.\nOur internal reference is Pinecone.',
  )
  const lines = ['M2.1', 'M2.2']
  assert.deepEqual(
    remainingLines(pending.state).map((x) => x.ref.field),
    lines,
  )
  assert.equal(await reviewPlan(pending), null)
  const action = {
    type: 'handoff',
    value: 8400000,
    reading: 'other',
    approve: true,
    note: 'Compared both sources and the loss report.',
    line: 'M2.1',
  }
  const reason = 'The claim is closed on the loss run. Pinecone is the broker’s filing reference.'
  await assert.rejects(actOn(pending, action), /highlighted line/)
  for (const fields of [['M2.1'], ['M2.2', 'M2.2'], ['M2.1', 'M1.1'], [...lines, 'M2.2']])
    await assert.rejects(
      actOn(pending, { ...action, mailReview: { lines: fields, reason } }),
      /highlighted line/,
    )
  await assert.rejects(actOn(pending, { ...action, mailReview: { lines, reason: 'done' } }), DeskError)
  const checked = await actOn(pending, { ...action, mailReview: { lines, reason } })
  assert.deepEqual(checked.state.verification?.mailReview, { lines, reason })
  const brief = checked.state.verification!.brief!
  assert.deepEqual(missingCitations(checked.state, brief), [])
  const decision = await decide(checked, 'underwriter')
  const record = JSON.stringify(policyRecord(decision.state))
  for (const item of [...lines, reason, 'Pinecone']) assert.ok(record.includes(item))
  const dispute = await text(
    checked,
    'The freezer claim just reopened and counsel says another customer intends to sue.',
  )
  assert.equal(dispute.state.verification, undefined)
  assert.ok(dispute.state.analysis.problems.length > 0)
  await assert.rejects(actOn(dispute, { ...action, line: 'M3.1', mailReview: { lines, reason } }), DeskError)
  await assert.rejects(decide(dispute, 'underwriter'), DeskError)
})
