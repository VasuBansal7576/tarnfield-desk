import { unzipSync, strFromU8 } from 'fflate'
import { strict as assert } from 'node:assert'
import { GUIDE, PEOPLE, sha, type Snapshot } from '../domain/model'
import { factsForDecision } from '../domain/cited'
import { briefFor, missingCitations } from '../domain/brief'
import { auditPage, auditText } from '../domain/audit'
import { verifyDeliveries, type Delivery } from '../domain/transfers'
import { hasPolicyRecord, policyRecord } from '../domain/policy'
import { unpack, contents } from '../server/mail'
import { validateTrail } from '../server/workflow'

export async function verifyArchive(bytes: Uint8Array, expectedHead?: string) {
  assert.ok(bytes.byteLength < 70_000_000, 'Archive too large')
  let size = 0
  const names = new Set<string>()
  const entries = unzipSync(bytes, {
    filter: (t) => {
      const name = t.name
      assert.ok(
        /^(case\.(html|txt)|transfers\.json|history\.json|decision-brief\.json|policy-record\.json|evidence\/M[1-9]\d*\.eml)$/.test(
          name,
        ),
        'Unexpected file in audit pack',
      )
      assert.ok(!names.has(name), 'Duplicate file in audit pack')
      names.add(name)
      size += t.originalSize
      assert.ok(size < 75_000_000, 'Expanded audit pack too large')
      return true
    },
  })
  assert.ok(entries['history.json'], 'No case history in the pack')
  const bundle = JSON.parse(strFromU8(entries['history.json']))
  const history: Snapshot[] = bundle.history
  assert.equal(bundle.format, 'tarnfield.audit.v2')
  assert.equal(await validateTrail(history), true, 'Event chain or snapshot mismatch')
  const current = history.at(-1)!.state
  assert.deepEqual(
    { ...bundle, history: undefined },
    {
      format: 'tarnfield.audit.v2',
      caseId: current.id,
      fictional: true,
      guide: GUIDE,
      people: PEOPLE,
      history: undefined,
    },
    'Unrecognized guide, roster or case metadata',
  )
  const expected = [
    'case.html',
    'case.txt',
    'history.json',
    'transfers.json',
    ...current.messages.map((m) => 'evidence/M' + m.number + '.eml'),
  ]
  if (current.verification?.brief) expected.push('decision-brief.json')
  if (hasPolicyRecord(current)) expected.push('policy-record.json')
  assert.deepEqual(Array.from(names).sort(), expected.sort(), 'Missing or unexpected audit file')
  assert.equal(
    strFromU8(entries['case.txt']) === auditText(history),
    true,
    'The case summary differs from the audit record',
  )
  for (const { event, state } of history) {
    assert.equal(event.guide, bundle.guide.version)
    const decision = state.decisions.at(-1)
    if (decision?.cited && ['refer', 'decision'].includes(event.transfer?.kind ?? '')) {
      assert.ok(state.verification?.brief, 'Cited facts have no verified brief')
      assert.equal(missingCitations(state, state.verification.brief).length, 0, 'Referenced sources missing')
      assert.deepEqual(
        state.verification.brief,
        JSON.parse(JSON.stringify(briefFor(state, state.verification.evidence))),
      )
      assert.deepEqual(
        decision.cited,
        factsForDecision(state.verification, { basis: decision.basis, ids: decision.cited.map((c) => c.id) }),
      )
    }
    assert.equal(event.actor, event.by === 'intake' ? 'Intake agent' : bundle.people[event.by].name)
    assert.equal(event.recommendation, state.analysis.recommendation)
    for (const m of state.messages) assert.equal(await sha(entries['evidence/M' + m.number + '.eml']), m.hash)
  }
  for (const m of current.messages) {
    const mail = await unpack(entries['evidence/M' + m.number + '.eml'])
    for (const f of current.files.filter((f) => f.mail === m.number)) {
      const bytes = contents(mail.attachments[f.index].content)
      assert.equal(await sha(bytes), f.id, 'Original attachment mismatch')
    }
  }
  if (current.verification?.brief) {
    assert.equal(missingCitations(current, current.verification.brief).length, 0, 'Brief source unavailable')
    assert.deepEqual(
      current.verification.brief,
      JSON.parse(JSON.stringify(briefFor(current, current.verification.evidence))),
    )
    assert.deepEqual(JSON.parse(strFromU8(entries['decision-brief.json'])), current.verification.brief)
  }
  const transfers: Delivery[] = JSON.parse(strFromU8(entries['transfers.json']))
  await verifyDeliveries(history, transfers)
  assert.equal(
    strFromU8(entries['case.html']) === auditPage(history),
    true,
    'The reading copy differs from the audit record',
  )
  assert.equal(
    !!entries['decision-brief.json'],
    !!current.verification?.brief,
    'A stale or missing handoff was found.',
  )
  assert.equal(
    !!entries['policy-record.json'],
    hasPolicyRecord(current),
    'A stale or missing policy record was found.',
  )
  if (hasPolicyRecord(current)) {
    const record = JSON.parse(strFromU8(entries['policy-record.json']))
    assert.deepEqual(record, JSON.parse(JSON.stringify(policyRecord(current))))
  }
  const digest = history.at(-1)!.event.digest
  if (expectedHead) assert.equal(expectedHead, digest, 'Head does not match independently saved digest')
  return { current, history, transfers, digest }
}
