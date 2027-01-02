import test from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { act, openSubmission, receive, validateTrail } from '../server/workflow'
import { confirmReview, reviewPlan } from '../server/review'
import { makeMail } from '../server/mail'
import { DeskError, current, type Snapshot } from '../domain/model'
import { brokerPlan } from '../domain/requests'
import { missingCitations } from '../domain/brief'
import { policyRecord } from '../domain/policy'
import { hasOpenHold } from '../domain/scope'
const input = (id: string) => readFileSync('public/samples/' + id + '.eml')
const start = (id: string) => openSubmission(input(id), 'TF-FORM', Date.parse('2026-12-30T09:15:00Z'))
const apply = (s: Snapshot, a: unknown) => act(s, a, 'assistant', s.state.updated + 5)
const ask = (s: Snapshot) => apply(s, { type: 'send', body: s.state.analysis.draft, approve: true })
for (const [key, reply, total, wrong, count] of [
  ['FILL-02', 'FILL-02R', 9_620_000, 12_620_000, 1],
  ['FILL-23', 'FILL-23R', 9_620_000, 8_620_000, 1],
  ['FILL-23', 'FILL-23L', 8_620_000, 9_620_000, 2],
] as const)
  test('Follow the replacement evidence on ' + reply, async () => {
    const original = await start(key)
    const s = original.state
    const open = brokerPlan(s, s.updated)
    const check = s.analysis.problems.find((p) => p.code === 'pdf_disagreement')!
    assert.equal(s.analysis.amount, null)
    assert.equal(open.toAsk.length, 1)
    assert.ok(open.draft.includes('$' + total.toLocaleString('en-US')))
    assert.ok(open.draft.includes('$' + wrong.toLocaleString('en-US')))
    assert.ok(current(s, 'application')!.marks[check.refs[0].field].disagreement)
    const sent = await ask(original)
    const answered = await receive(sent, input(reply), 'assistant', sent.state.updated + 60)
    assert.equal(answered.state.analysis.amount, null)
    const plan = await reviewPlan(answered)
    assert.ok(plan)
    assert.equal(plan.pairs.length, count)
    assert.equal(plan.amount, total)
    assert.equal(plan.changes[0].values[0].source.field, check.refs[0].field)
    const { pairs, basis, reason, note, scope } = plan
    const confirm = { pairs, basis, reason, note, scope, approve: true, value: total, line: plan.line.id }
    const at = answered.state.updated + 1
    await assert.rejects(confirmReview(answered, { ...confirm, value: wrong }, 'assistant', at), DeskError)
    const hand = await confirmReview(answered, confirm, 'assistant', at)
    const prepared = hand.at(-1)!
    assert.deepEqual(missingCitations(prepared.state, prepared.state.verification!.brief!), [])
    assert.equal(brokerPlan(prepared.state, prepared.state.updated).resolved, 1)
    const quote = await act(
      prepared,
      {
        type: 'decision',
        action: 'quote',
        approve: true,
        reason: 'The corrected form and schedule match by site within authority.',
      },
      'underwriter',
      prepared.state.updated + 1,
    )
    assert.ok(await validateTrail([original, sent, answered, ...hand, quote]))
    const record = policyRecord(quote.state)
    assert.equal(record.totalInsuredValue, total)
    assert.equal(record.sources.application.text, '$' + total.toLocaleString('en-US'))
    assert.notEqual(record.sources.application.sha256, check.refs[0].file)
    assert.ok(JSON.stringify(record.decisionBrief).includes(check.refs[0].file))
  })

test('Replacing the original PDF cannot silently lift the restriction in its memo', async () => {
  const paused = await start('FILL-22')
  const { unpack, contents } = await import('../server/mail')
  const mail = await unpack(input('FILL-01'))
  const replacement = mail.attachments.find((t) => t.filename === 'Package request.pdf')!
  const next = await receive(
    paused,
    makeMail(
      'Attached is the revised application.',
      'Re: ' + paused.state.messages[0].subject,
      '',
      [{ filename: replacement.filename!, bytes: contents(replacement.content) }],
      paused.state.messages[0],
    ),
    'assistant',
    paused.state.updated + 1,
  )
  assert.equal(await reviewPlan(next), null)
  const [old, newer] = next.state.files.filter((f) => f.application)
  const selected = await apply(next, {
    type: 'select',
    pairs: [{ old: old.id, current: newer.id }],
    reason: 'The replacement shows the same coverage.',
  })
  assert.ok(hasOpenHold(selected.state))
  assert.equal(selected.state.analysis.amount, null)
  assert.equal(brokerPlan(selected.state, selected.state.updated).draft, '')
  await assert.rejects(ask(selected), DeskError)
  await assert.rejects(
    apply(selected, { type: 'send', approve: true, body: 'Please send the updated schedule.' }),
    /pause/,
  )
})

test('The release sample has exactly one reviewable line. A human still makes the release.', async () => {
  const paused = await start('FILL-22')
  const next = await receive(paused, input('FILL-22R'), 'assistant', paused.state.updated + 1)
  assert.ok(hasOpenHold(next.state))
  const answer = {
    type: 'release',
    approve: true,
    line: 'M2.3',
    reason: 'The later broker reply gives explicit permission to resume quoting.',
  }
  await assert.rejects(apply(next, { ...answer, line: 'M2.1' }), DeskError)
  const released = await apply(next, answer)
  assert.equal(released.state.analysis.amount, 9_620_000)
})
