/** Scores the same ONNX checkpoint used in the public desk, using changed raw mail too.
 * Targets live in this harness only. They cannot be loaded by either production bundle. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { localEvidenceModel } from './agent-node'
import { makePacket } from '../agent/evidence'
import { investigate, visibleSteps, readJournal } from '../agent/investigate'
import { weights, modelName } from '../agent/version'
import { makeMail } from '../server/mail'
import { openSubmission } from '../server/workflow'
import { type Snapshot, type Submission, usd } from '../domain/model'
import { generate, standard } from '../domain/fiction'
const model = await localEvidenceModel()
const root = 'work/evidence-agent'
mkdirSync(root, { recursive: true })
const rows = JSON.parse(readFileSync('server/generated/initial.json', 'utf8')) as Snapshot[]
const subjects = new Map(rows.map((r) => [r.state.id, r.state]))
const metrics: {
  type: string
  file: string
  query: string
  wanted: string[]
  found: string[]
  passed: boolean
  elapsed: number
  scored: number
}[] = []
async function test(type: string, s: Submission, query: string, wanted: string[], requireAll = false) {
  const packet = makePacket(s)
  const run = await investigate(packet, query, model.rank)
  assert.deepEqual(run.steps, await readJournal(s, run.journal))
  const picks = visibleSteps(run.steps).map((t) => t.hits[0].passage)
  const found = picks.map((p) => p.id)
  const passed = wanted.length
    ? requireAll
      ? wanted.every((id) => found.includes(id))
      : wanted.includes(found[0])
    : found.length === 0
  metrics.push({
    type,
    file: s.id,
    query,
    wanted,
    found,
    passed,
    elapsed: run.journal.elapsed,
    scored: run.steps.reduce((n, t) => n + t.compared, 0),
  })
  if (!passed)
    console.log(
      'MISS',
      s.id,
      query || 'Auto',
      wanted.join(','),
      'got',
      found.join(','),
      'scores',
      run.steps[0]?.hits
        .slice(0, 2)
        .map((h) => h.passage.id + ' ' + h.score)
        .join(' '),
    )
  return picks
}
const checks: [number, string, string[]][] = [
  [1040, 'What is the amount for 42 Loom Way?', ['M2.1']],
  [1040, 'How much of this risk is at 18 Fen Row?', ['D3/E6']],
  [1040, 'When does coverage start?', ['D1/term']],
  [1040, 'Which site is built in steel?', ['D3/D6']],
  [1040, 'What claims did they have?', ['D2/claims', 'D2/passage1']],
  [1040, 'What is the general liability limit?', ['D1/gl']],
  [1040, 'Which broker sent this in?', ['D1/broker']],
  [1047, 'What happened in the prior claim?', ['D3/description']],
  [1047, 'How much was paid on the loss?', ['D3/paid']],
  [1047, 'Were any reserves left?', ['D3/reserve']],
  [1047, 'When did the loss happen?', ['D3/date']],
  [1047, 'What business is the insured in?', ['D1/industry']],
  [1047, 'What are the annual sales?', ['D1/sales']],
  [1047, 'What is the reported value of contents at 18 Park Ave?', ['D2/F9']],
  [1049, 'Which site is made of wood according to the survey?', ['M2.3']],
  [1049, 'How much GL does the broker want per occurrence?', ['M2.4']],
  [1049, 'What is the aggregate liability limit on the application?', ['D1/aggregate']],
  [1049, 'When was the loss report issued?', ['D3/issued']],
  [1049, 'What material is listed for 74 Birch Avenue in the spreadsheet?', ['D2/D6']],
  [1049, 'Which address in Akron is included?', ['D2/E8', 'D2/D8', 'D2/C8']],
  [1040, 'Is the freighter covered for maritime piracy in Singapore?', []],
  [1040, 'Who installed the sprinkler system?', []],
  [1040, 'What is the amount at 99 Jupiter Drive?', []],
  [1047, 'Who is the owner of the competing brokerage?', []],
  [1047, 'What is the airspeed of an unladen swallow?', []],
  [1049, 'How old is the roof at 74 Birch Avenue?', []],
  [1049, 'Does the policy cover cyber extortion?', []],
  [1049, 'What does the asbestos survey cost?', []],
]
const cases: [number, string[]][] = [
  [1040, ['M2.1', 'D3/E7', 'D1/value', 'D2/claims']],
  [1047, ['M1.3', 'D1/value', 'D3/description']],
  [1049, ['M2.3', 'M2.4', 'D2/D6', 'D1/gl']],
  [1048, ['D1/value', 'D3/E6:E7']],
  [1046, ['M1.4', 'D3/description', 'D1/value']],
  [1038, ['D3/issued']],
]
for (const [id, expected] of cases) await test('seeded brief', subjects.get('TF-' + id)!, '', expected, true)
for (const [id, query, expected] of checks)
  await test(
    expected.length ? 'specific question' : 'not in packet',
    subjects.get('TF-' + id)!,
    query,
    expected,
  )
const addresses = [
  'Orchard Lane',
  'Bison Court',
  'Kite Road',
  'Merritt Street',
  'Bridge Avenue',
  'Spruce Hill',
  'Mill Loop',
  'Juniper Boulevard',
  'Canary Close',
  'Elgin Drive',
  'Bell Way',
  'Ash Place',
]
for (const [i, name] of addresses.entries()) {
  const first = i % 2 === 0,
    base = (first ? 1_730_060 : 6_706_490) + i * 73411
  const old = first ? '45 Market St' : '60 Stone Way',
    where = 62 + i * 11 + ' ' + name,
    updated = base + 165_901
  const note = [
    'The appraisal team has just checked the site.',
    'Our CFO is comfortable with the package.',
    'I should have their signed copy by Tuesday.',
  ][i % 3]
  const change = [
    'Please use ' + usd(updated) + ' for ' + where + '. The workbook has the old value.',
    'Change the insured amount at ' + where + ' to ' + usd(updated) + '.',
    'The correct value at ' + where + ' is ' + usd(updated) + '. Please update the file.',
  ][i % 3]
  const lines = i % 4 < 2 ? [note, change] : [change, note]
  const a = first ? base : 2970000,
    b = first ? 4210000 : base
  const x = await generate({
    ...standard,
    dayton: a,
    akron: b,
    app: a + b,
    insured: 'Forsyth Trading ' + (i + 1),
    instructions: lines.join('\n'),
  })
  const docs = x.files.map((f, j) => {
    let bytes = new Uint8Array(Buffer.from(f.data, 'base64')) as Uint8Array
    if (j === 1) {
      const set = unzipSync(bytes)
      const sheet = 'xl/worksheets/sheet1.xml'
      assert.ok(strFromU8(set[sheet]).includes(old))
      set[sheet] = strToU8(strFromU8(set[sheet]).replace(old, where))
      bytes = zipSync(set)
    }
    return { filename: 'Evidence ' + (i + 5) + '-' + (j + 2) + (j === 1 ? '.xlsx' : '.pdf'), bytes }
  })
  const offset = i % 3
  const parts = [...docs.slice(offset), ...docs.slice(0, offset)]
  const raw = makeMail(x.body, x.subject, x.sender, parts, undefined, 'ALT' + i, Date.UTC(2026, 11, 30))
  const id = 'ALT-' + (i + 1)
  writeFileSync(root + '/' + id + '.eml', raw)
  const { state } = await openSubmission(raw, id, Date.UTC(2026, 11, 30, 1))
  const cell = first ? 'E6' : 'E7'
  const wanted = [
    'M1.' + (1 + lines.indexOf(change)),
    'D' + (parts.indexOf(docs[1]) + 1) + '/' + cell,
    'D' + (parts.indexOf(docs[0]) + 1) + '/value',
  ]
  const got = await test('changed raw mail', state, '', wanted, true)
  if (wanted.every((id) => got.some((p) => p.id === id))) {
    assert.ok(got.find((p) => p.source.field === cell)?.text.includes(usd(base)))
    assert.ok(got.find((p) => p.group === 'mail')?.text.includes(usd(updated)))
  }
}
// A second set of questions was specified after tuning. The layouts
// had already exercised the deterministic parser, not these retrieval prompts.
// See tests/fixtures/outside.zip for the original, independently authored MIME.
const outside = unzipSync(readFileSync('tests/fixtures/outside.zip'))
const auditStart = metrics.length
for (const [id, amount, material] of [
  ['EF-101', 'C6', 'D7'],
  ['EF-201', 'B8', 'F9'],
  ['EF-301', 'E5', 'A6'],
] as const) {
  const { state } = await openSubmission(outside[id + '.eml'], id, Date.UTC(2026, 11, 30, 10))
  for (const [q, want] of [
    ['What is the property value at the Erie location on 74 Birch Avenue?', ['D2/' + amount]],
    ['What construction does the schedule show for 603 Ash Street?', ['D2/' + material]],
    ['How much has the insurer set aside in reserves?', ['D3/reserve']],
    ['Find the total incurred on the loss experience statement.', ['D3/incurred']],
    ['What is the per occurrence liability coverage on page two?', ['D1/gl']],
    ['Find the annual receipts reported on the application.', ['D1/sales']],
    ['Which month is the broker asking us to review for?', ['M1.3']],
    ['Is a hurricane deductible shown for that property?', []],
  ] as [string, string[]][])
    await test('new prompts · other layouts', state, q, want)
}
assert.equal(metrics.length - auditStart, 24)
await model.release()
const summary = Object.fromEntries(
  [...new Set(metrics.map((m) => m.type))].map((type) => {
    const group = metrics.filter((m) => m.type === type)
    return [type, { pass: group.filter((m) => m.passed).length, n: group.length }]
  }),
)
console.log('ONNX live model ·', modelName, JSON.stringify(summary))
writeFileSync(root + '/study.json', JSON.stringify({ modelName, weights, summary, metrics }, null, 2) + '\n')
