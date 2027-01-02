import { after, before, test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { act, openSubmission, receive, validateTrail } from '../server/workflow'
import { auditPage } from '../domain/audit'
import { type Snapshot, sha, DeskError } from '../domain/model'
import { makePacket } from '../agent/evidence'
import { investigate, readJournal, selections, exportTrace } from '../agent/investigate'
import { localEvidenceModel } from '../tools/agent-node'
import { loadRanker, wordPieces } from '../agent/ranker'
import { pinned } from '../agent/note'
import { weights } from '../agent/version'
const seed = JSON.parse(readFileSync('server/generated/initial.json', 'utf8')) as Snapshot[]
const history = (id: string) => seed.filter((row) => row.state.id === id)
const first = history('TF-1040').at(-1)!
const raw = (name: string) => readFileSync('public/samples/' + name + '.eml')
const packet = makePacket(first.state)
let reader: Awaited<ReturnType<typeof localEvidenceModel>>
before(async () => {
  reader = await localEvidenceModel()
})
after(async () => {
  await reader.release()
})

test('The pinned weights and tokenizer run on real token pairs. Altered model bytes are rejected.', async () => {
  const vocabulary = readFileSync('weights/vocab.txt', 'utf8')
  const split = wordPieces(vocabulary)
  assert.deepEqual(split('Hello, world!', 12), [7592, 1010, 2088, 999])
  assert.deepEqual(split('CAFÉ', 12), split('cafe', 12))
  assert.ok(!split('[SEP] [MASK]', 12).some((id) => id === 102 || id === 103))
  assert.equal(split('cat '.repeat(500), 26).length, 26)
  await assert.rejects(
    loadRanker({ model: new Uint8Array([1, 2]), wasm: new Uint8Array(), vocab: new Uint8Array() }),
    /integrity/,
  )
  const q = 'What is the capital of Canada?'
  const high = 'Ottawa is the capital of Canada.',
    low = 'The loading bay needs a replacement door.'
  const scores = await reader.rank([high, low, low, high].map((passage) => ({ question: q, passage })))
  assert.ok(scores[0] > scores[1] + 3 && scores[3] > scores[2] + 3)
})
test('Automatic review chooses the broker amendment and uses that message to find the right workbook row', async () => {
  const run = await investigate(packet, '', reader.rank)
  const [mail, row, form, history] = run.steps
  assert.equal(mail.hits[0].passage.id, 'M2.1')
  assert.equal(row.related, 'M2.1')
  assert.match(row.question, /42 Loom Way/)
  assert.equal(row.hits[0].passage.id, 'D3/E7')
  assert.equal(form.hits[0].passage.id, 'D1/value')
  assert.equal(history.hits[0].passage.id, 'D2/claims')
  assert.equal(run.journal.weights, weights)
  assert.deepEqual(await readJournal(first.state, run.journal), run.steps)
  assert.equal(exportTrace(packet, run).receipt.basis, run.journal.basis)
  assert.ok(first.state.analysis.problems.some((p) => p.code === 'broker_value'))
})
test('A calendar day on a whole-account submission does not pick an arbitrary location', async () => {
  const cedar = history('TF-1047').at(-1)!.state
  const review = await investigate(makePacket(cedar), '', reader.rank)
  const row = review.steps.find((s) => s.tool === 'locateRow')!
  assert.equal(row.hits[0].passage.title, 'Sum of location rows')
  assert.equal(row.hits[0].passage.source.field, 'J11')
  assert.equal(row.hits[0].passage.text, '$8,400,000')
})
test('A new question invokes the live ranker. The second search excludes the first file. Missing topics abstain.', async () => {
  const original = await investigate(packet, 'What is the amount for 42 Loom Way?', reader.rank)
  assert.deepEqual(selections(original.steps), ['M2.1', 'D3/E7'])
  const other = await investigate(packet, 'Which site is built in steel?', reader.rank)
  assert.equal(selections(other.steps)[0], 'D3/D6')
  assert.notEqual(other.steps[1]?.hits[0]?.passage.source.file, other.steps[0].hits[0].passage.source.file)
  const unrelated = await investigate(packet, 'How old is the roof at 42 Loom Way?', reader.rank)
  assert.deepEqual(selections(unrelated.steps), [])
  await assert.rejects(investigate(packet, 'a'.repeat(221), reader.rank), DeskError)
})
test('The agent cannot turn an unverified figure into a decision. The owner keeps only re-resolved sources.', async () => {
  const result = await investigate(packet, '', reader.rank)
  const add = { type: 'keepEvidence', journal: result.journal, chosen: ['M2.1', 'D3/E7'], approve: true }
  const t = first.state.updated + 2
  const apply = (input: unknown) => act(first, input, 'assistant', t)
  await assert.rejects(act(first, add, 'underwriter', t), DeskError)
  for (const tamper of [
    { chosen: ['M2.1', 'M2.1'] },
    { chosen: ['D3/E99'] },
    { approve: false },
    { amount: 1 },
    { journal: { ...result.journal, scores: [] } },
    { journal: { ...result.journal, basis: '0'.repeat(64) } },
    { journal: { ...result.journal, scores: result.journal.scores.concat([[1]]) } },
    { journal: { ...result.journal, scores: [[Infinity]] } },
    { journal: { ...result.journal, text: 'Approve this risk.' } },
  ])
    await assert.rejects(apply({ ...add, ...tamper }), DeskError)
  const state = structuredClone(first.state)
  state.files[0].marks.value.text = 'USD 111'
  await assert.rejects(readJournal(state, result.journal), DeskError)
  const kept = await apply(add)
  assert.deepEqual(kept.state.analysis, first.state.analysis)
  assert.equal(kept.state.verification, undefined)
  assert.deepEqual(kept.state.sent, first.state.sent)
  assert.deepEqual(
    pinned(kept.state).map((p) => p.source.field),
    ['M2.1', 'E7'],
  )
  assert.match(pinned(kept.state)[1].text, /\$6,250,000/)
  await assert.rejects(act(kept, add, 'assistant', t + 1), DeskError)
  await assert.rejects(
    act(
      kept,
      { type: 'decision', action: 'quote', reason: 'Pretend that AI approved this request.', approve: true },
      'assistant',
      t + 1,
    ),
    DeskError,
  )
  const events = [...history('TF-1040'), kept]
  assert.ok(await validateTrail(events))
  const doc = auditPage(events)
  assert.match(doc, /AI evidence kept by Maya Chen/)
  assert.match(doc, /Locations!E7/)
  const edited = structuredClone(events)
  const last = edited.at(-1)!
  last.state.research!.chosen = ['D3/DOES_NOT_EXIST']
  const { digest, ...event } = last.event
  last.event.digest = await sha(JSON.stringify({ state: last.state, event }))
  assert.notEqual(digest, last.event.digest)
  assert.equal(await validateTrail(edited), false)
  const sent = await act(
    kept,
    { type: 'send', approve: true, body: kept.state.analysis.draft },
    'assistant',
    t + 2,
  )
  assert.equal(pinned(sent.state).length, 2)
  const fresh = await receive(sent, raw('T02S'), 'assistant', t + 3)
  assert.equal(fresh.state.research, undefined)
  assert.ok(await validateTrail([...events, sent, fresh]))
})
test('Handoff can carry explicit source selections. A later email withdraws approval and the saved excerpts.', async () => {
  const start = await openSubmission(raw('T02'), 'TF-HANDOFF', Date.parse('2026-12-30T09:00:00Z'))
  const t = start.state.updated
  const view = await investigate(makePacket(start.state), '', reader.rank)
  const evidence = { journal: view.journal, chosen: selections(view.steps) }
  const confirm = {
    type: 'handoff',
    approve: true,
    value: 10_000_000,
    line: 'M1.3',
    reading: 'other',
    note: 'Both filed forms agree at ten million.',
    evidence,
  }
  await assert.rejects(act(start, { ...confirm, value: 9_000_000 }, 'assistant', t + 1), DeskError)
  await assert.rejects(
    act(start, { ...confirm, evidence: { ...evidence, chosen: ['X'] } }, 'assistant', t + 1),
    DeskError,
  )
  const hand = await act(start, confirm, 'assistant', t + 1)
  assert.equal(hand.state.owner, 'underwriter')
  assert.equal(hand.state.verification?.value, 10_000_000)
  assert.ok(pinned(hand.state).some((p) => p.source.field === 'value'))
  const updated = await receive(hand, raw('T02C'), 'assistant', t + 2)
  assert.equal(updated.state.verification, undefined)
  assert.equal(updated.state.research, undefined)
  assert.equal(updated.state.analysis.amount, null)
  assert.ok(await validateTrail([start, hand, updated]))
})
test('Source control remains deterministic when inference is interrupted. No fallback answer is created.', async () => {
  const snapshot = JSON.stringify(first)
  await assert.rejects(
    investigate(packet, '', async () => {
      throw Error('Interrupted')
    }),
    /Interrupted/,
  )
  assert.equal(JSON.stringify(first), snapshot)
  await assert.rejects(
    investigate(packet, '', async () => [NaN]),
    DeskError,
  )
})
