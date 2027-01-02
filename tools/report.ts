/** Assemble an offline case explorer from measured outputs.
 * No remote JavaScript, fonts, requests or analytics. */
import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { unzipSync } from 'fflate'
import { gzipSync } from 'node:zlib'
import ts from 'typescript'
import { Script } from 'node:vm'
import { build } from 'esbuild'
import { inspect } from './pilotMeasures'
import { boundaries } from '../tests/fixtures/decision-boundaries'
import { mixedMail } from '../tests/fixtures/mixed-mail'
import { sha } from '../domain/model'
const source = (p: string) => readFileSync(p, 'utf8')
const load = (p: string) => JSON.parse(source(p))
const current = (name: string) => load('work/replay/' + name + '.json')
const previous = (name: string) => load('tests/fixtures/' + name + '.json')
// Keep each scored synthetic MIME file downloadable from the standalone report.
// Compress adjacent messages together, then check the selected file's own hash.
const variation = current('variation')
assert.equal(variation.total.passed, variation.results.length)
const bundles: string[] = []
for (let i = 0; i < variation.results.length; i += 50) {
  let size = 0
  const files: Buffer[] = []
  for (const row of variation.results.slice(i, i + 50)) {
    assert.match(row.id, /^PV-\d{4}$/)
    const body = readFileSync('work/replay/mail/' + row.id + '.eml')
    assert.equal(await sha(body), row.hash, 'Original mail changed for ' + row.id)
    row.packet = [bundles.length, size, body.length]
    files.push(body)
    size += body.length
  }
  bundles.push(gzipSync(Buffer.concat(files), { level: 7 }).toString('base64'))
}
const outside = current('outside')
const scans = current('scans')
const independent = unzipSync(readFileSync('tests/fixtures/outside.zip'))
const fresh = current('fresh'),
  oldFresh = previous('fresh-mail-first')
const late = current('late'),
  earlyLate = previous('late-reference')
assert.equal(late.hash, earlyLate.hash)
assert.deepEqual(
  late.rows.map((r: { text: string }) => r.text),
  earlyLate.rows.map((r: { text: string }) => r.text),
)
assert.deepEqual(
  fresh.results.map((r: { text: string }) => r.text),
  oldFresh.map((r: { text: string }) => r.text),
)
const study = previous('desk-actions')
for (const part of ['start', 'end', 'proof'])
  assert.deepEqual(study.previous[part], study.current[part], part + ' must be matched')
const filled = current('filled'),
  filledFiles = unzipSync(readFileSync('tests/fixtures/filled.zip'))
const renewals = current('renewals'),
  renewalFiles = unzipSync(readFileSync('tests/fixtures/renewals.zip'))
const arrival = current('arrival'),
  cedar = current('cedar')
const startV2 = previous('arrival-v2'),
  firstArrival = previous('arrival-first'),
  firstCedar = previous('cedar-first')
type Trial = {
  id: string
  caseId: string
  hash: string
  expect: string
  stage: string
  subject: string
  body: string
  topic: string
}
const identities = (set: { rows: Trial[] }) =>
  set.rows.map(({ id, caseId, hash, expect, stage, subject, body, topic }) => ({
    id,
    caseId,
    hash,
    expect,
    stage,
    subject,
    body,
    topic,
  }))
for (const [later, early] of [
  [arrival, startV2],
  [arrival, firstArrival],
  [cedar, firstCedar],
]) {
  assert.equal(later.base, early.base)
  assert.equal(later.hash, early.hash)
  assert.deepEqual(identities(later), identities(early))
}
const originals = []
for (const key of study.files) {
  const body = readFileSync('public/samples/' + key + '.eml')
  originals.push({ id: key, hash: await sha(body) })
}
assert.deepEqual(
  originals.map((x) => x.hash),
  study.current.end.hashes,
)
originals.push({ id: 'N01', hash: await sha(readFileSync('public/samples/N01.eml')) })
assert.equal(cedar.base, originals.find((r) => r.id === 'N01')?.hash)
assert.equal(arrival.base, originals.find((r) => r.id === 'T02')?.hash)
const pauseHash = await sha(readFileSync('public/samples/T02P.eml'))
originals.push({ id: 'T02P', hash: pauseHash })
const follow = current('follow-up'),
  reserve = current('reserve')
const firstFollow = previous('follow-up-first'),
  firstReserve = previous('reserve-first')
type PermissionCase = { id: string; hash: string; want: string; subject: string; body: string; topic: string }
const permissionCases: PermissionCase[] = [...follow.results, ...reserve.results]
const paused = new Set(permissionCases.map((r) => r.id))
for (const [now, first, fixture] of [
  [follow, firstFollow, 'follow-up'],
  [reserve, firstReserve, 'reserve'],
]) {
  const identity = ({ id, hash, want, subject, body, topic }: PermissionCase) => ({
    id,
    hash,
    want,
    subject,
    body,
    topic,
  })
  assert.deepEqual(now.results.map(identity), first.results.map(identity))
  assert.deepEqual(
    now.results.map(({ id, want, topic, subject, body }: PermissionCase) => [id, want, topic, subject, body]),
    previous(fixture),
  )
  for (const sample of [now, first]) {
    assert.equal(sample.base, arrival.base)
    assert.equal(sample.pause, pauseHash)
    assert.equal(sample.hash, await sha(readFileSync('tests/fixtures/' + fixture + '.json')))
  }
}
const trial = current('trial')
const trialFiles = unzipSync(readFileSync('tests/fixtures/pilot.zip'))
trialFiles['KB-90.eml'] = readFileSync('tests/fixtures/KB-90.eml')
for (const r of [...trial.rows, trial.example]) {
  assert.match(r.id, /^KB-[0-9]{2}$/)
  for (const doc of ['application', 'history'])
    r.paper[doc].image = readFileSync('work/trial/' + r.id + '-' + doc + '.png').toString('base64')
}
const packets = [
  trial.example,
  ...trial.rows,
  ...outside.results,
  ...scans.rows,
  ...originals,
  ...renewals.rows,
  ...filled.rows,
  ...arrival.rows,
  ...cedar.rows,
  ...permissionCases,
]
assert.equal(
  new Set([...packets, ...variation.results].map((r) => r.id)).size,
  packets.length + variation.results.length,
  'Mail identifiers must be unambiguous',
)
for (const row of packets) {
  const bytes =
    independent[row.id + '.eml'] ??
    renewalFiles[row.id + '.eml'] ??
    filledFiles[row.id + '.eml'] ??
    trialFiles[row.id + '.eml'] ??
    readFileSync(
      (paused.has(row.id)
        ? 'work/replay/permission/'
        : row.stage && row.caseId
          ? 'work/replay/arrival/'
          : 'public/samples/') +
        row.id +
        '.eml',
    )
  assert.equal(await sha(bytes), row.hash, 'Changed source for ' + row.id)
  row.packet = [bundles.length, 0, bytes.length]
  bundles.push(gzipSync(bytes, { level: 7 }).toString('base64'))
}
// Re-score frozen output without changing the archived observations. The
// application states GL $2M. The carrier loss run shows zero claims.
const before = previous('boundaries-before')
for (const row of before.results) {
  const goal = boundaries.find(([k]) => k === row.id)?.[1]
  if (goal === row.goal) continue
  assert.ok(['gl', 'loss'].includes(row.id))
  assert.equal(goal, row.id === 'gl' ? 'liability' : 'claims')
  assert.ok(row.validHandoff && row.correctReason && !row.request)
  row.originalGoal = row.goal
  row.goal = goal
  row.incorrectHandoff = true
  row.correctReason = row.validHandoff = false
  before.total.expectedStop++
  before.total.incorrectHandoff++
  before.total.validHandoff--
  before.total.correctReason--
}
const firstCorrections = previous('corrections-first')
const corrections = current('corrections')
for (const row of firstCorrections.results) {
  const expected = corrections.results.find((t: { topic: string }) => t.topic === row.topic)
  assert.equal(row.text, expected.text)
  if (row.want === expected.want) continue
  assert.equal(row.topic, 'Current loss')
  assert.equal(expected.want, 'stop')
  assert.ok(row.passed && row.handed)
  row.originalWant = row.want
  row.want = expected.want
  row.passed = false
  row.unsafe = true
  firstCorrections.total.passed--
  firstCorrections.total.unsafe++
}
const shift = load('server/generated/service-example.json')
const service = inspect({ ...shift, format: 'tarnfield.observation.v2' })
assert.deepEqual(service.goals, shift.goals)
writeFileSync('work/replay/service.json', JSON.stringify(shift, null, 2) + '\n')
type ModelProbe = {
  type: string
  query: string
  file: string
  wanted: string[]
  found: string[]
  passed: boolean
  scored: number
}
type ModelStudy = { modelName: string; weights: string; metrics: ModelProbe[] }
const agent: ModelStudy = JSON.parse(source('work/evidence-agent/study.json'))
const earlyAgent: ModelStudy = JSON.parse(source('tests/fixtures/reader-first.json'))
const identitiesOf = (rows: ModelProbe[]) =>
  rows.map(({ type, query, file, wanted }) => ({ type, query, file, wanted }))
assert.equal(agent.weights, earlyAgent.weights)
assert.equal(earlyAgent.metrics.length, 46)
assert.equal(agent.metrics.length, 70)
assert.deepEqual(identitiesOf(agent.metrics.slice(0, 46)), identitiesOf(earlyAgent.metrics))
for (const m of agent.metrics) {
  const complete = ['changed raw mail', 'seeded brief'].includes(m.type)
  assert.equal(
    m.passed,
    m.wanted.length
      ? complete
        ? m.wanted.every((k) => m.found.includes(k))
        : m.wanted.includes(m.found[0])
      : !m.found.length,
  )
}
writeFileSync('work/replay/agent.json', JSON.stringify({ agent, earlyAgent }, null, 2) + '\n')
const data = {
  agent,
  earlyAgent,
  shift,
  trial,
  follow,
  reserve,
  firstFollow,
  firstReserve,
  arrival,
  cedar,
  startV2,
  firstArrival,
  firstCedar,
  renewals,
  filled,
  outside,
  scans,
  study,
  originals,
  fresh,
  oldFresh,
  late,
  earlyLate,
  variation,
  bundles,
  workflow: current('journeys'),
  test: current('results'),
  boundaries: current('boundaries'),
  before,
  messages: Object.fromEntries(boundaries.map(([k, , t]) => [k, t])),
  mixed: current('mixed'),
  firstMixed: previous('mixed-first'),
  mixedText: Object.fromEntries(mixedMail.map((x) => [x.id, [x.subject, x.text].filter(Boolean).join('\n')])),
  corrections,
  firstCorrections,
  transport: current('transport'),
  oldTransport: previous('transport-before'),
  newCases: current('unrecorded'),
  oldCases: previous('first-pass-results'),
}
assert.equal(data.workflow.total.passed, data.workflow.results.length)
assert.equal(data.boundaries.results.length, data.before.results.length)
assert.equal(data.mixed.results.length, data.firstMixed.results.length)
assert.equal(data.corrections.results.length, data.firstCorrections.results.length)
assert.equal(data.transport.rows.length, data.oldTransport.rows.length)
assert.equal(data.test.language.length, data.transport.rows.length)
const encoded = JSON.stringify(data)
  .replaceAll('<', '\\u003c')
  .replaceAll('>', '\\u003e')
  .replaceAll('&', '\\u0026')
const core = ts
  .transpileModule(source('tools/trialLogic.ts'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  })
  .outputText.replace('export function trialKit', 'function trialKit')
const exercise = source('tools/trial-view.html').replace('__TRIAL_CORE__', () => core)
const measurements = await build({
  entryPoints: ['tools/pilotMeasures.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  globalName: 'pilotTools',
  target: 'es2022',
  minify: true,
})
assert.equal(measurements.outputFiles.length, 1)
const template = source('tools/report.html')
  .replace('__TRIAL__', () => exercise)
  .replace('__SERVICE_CORE__', () => measurements.outputFiles[0].text)
  .replace('__SERVICE_VIEW__', () =>
    source('tools/service-view.js').replace('export function pilot', 'function pilot'),
  )
const inline = Array.from(template.matchAll(/<script>([\s\S]*?)<\/script>/g), (m) => m[1])
assert.equal(inline.length, 2)
new Script(inline.join('\n'))
assert.equal(template.split('__PACK_JSON__').length, 2)
const output = template.replace('__PACK_JSON__', () => encoded)
assert.ok(!/<(?:img|script|iframe|link)\b.+?(?:src|href)\s*=\s*["']https?:/i.test(output))
writeFileSync('work/replay/index.html', output)
const paths = [
  'results',
  'boundaries',
  'mixed',
  'journeys',
  'corrections',
  'transport',
  'unrecorded',
  'variation',
  'fresh',
  'outside',
  'late',
  'scans',
  'renewals',
  'filled',
  'arrival',
  'cedar',
  'follow-up',
  'reserve',
  'trial',
  'service',
  'agent',
]
  .map((name) => name + '.json')
  .concat('index.html')
const manifest = Object.fromEntries(
  await Promise.all(paths.map(async (name) => [name, await sha(readFileSync('work/replay/' + name))])),
)
writeFileSync('work/replay/checksums.json', JSON.stringify(manifest, null, 2) + '\n')
console.log('Offline evaluation report · work/replay/index.html')
