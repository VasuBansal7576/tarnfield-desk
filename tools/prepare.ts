/** Build the deterministic starting queue from the actual synthetic mail, never labels. */
import { copyFileSync, readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { prepareAgent } from './prepare-agent'
import { buildServiceExample } from './service-example'
import { openSubmission, act, receive, validateTrail } from '../server/workflow'
import { type Snapshot, type Role, lines } from '../domain/model'
import { repliesFor, catalog } from '../content/catalog'
await prepareAgent()
copyFileSync('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'public/pdf.worker.min.mjs')
mkdirSync('public/scan', { recursive: true })
for (const path of [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
])
  copyFileSync('node_modules/' + path, 'public/scan/' + path.split('/').at(-1))
const directory = 'public/samples'
const examples = Object.fromEntries(
  readdirSync(directory)
    .filter((f) => f.endsWith('.eml'))
    .sort()
    .map((file) => [file.slice(0, -4), readFileSync(directory + '/' + file).toString('base64')]),
)
for (const k of [
  ...catalog.map((x) => x.key),
  ...Object.keys(examples).flatMap((k) => repliesFor(k).map((v) => v.key)),
]) {
  if (!examples[k]) throw new Error('Missing sample ' + k)
}
const initial = [
  ['T01', 'TF-1048', 'review'],
  ['N01', 'TF-1047', 'review'],
  ['N02', 'TF-1046', 'underwriting'],
  ['N04', 'TF-1045', 'waiting'],
  ['M01B-1', 'TF-1044', 'review'],
  ['N05', 'TF-1043', 'underwriting'],
  ['N03', 'TF-1042', 'review'],
  ['A14-1', 'TF-1041', 'review'],
  ['T02', 'TF-1040', 'correction'],
  ['T08', 'TF-1039', 'quoted'],
  ['N06', 'TF-1038', 'waiting'],
  ['M06-1', 'TF-1037', 'partial'],
  ['J01', 'TF-1049', 'survey'],
] as const
const timeline: Snapshot[] = []
for (const [i, [key, id, stage]] of initial.entries()) {
  const time =
    stage === 'survey'
      ? Date.parse('2026-12-30T14:20:00Z')
      : stage === 'correction'
        ? Date.parse('2026-12-30T15:05:00Z')
        : key === 'N06'
          ? Date.parse('2026-12-28T15:05:00Z')
          : Date.parse('2026-12-30T16:22:00Z') - i * 12 * 60_000
  const first = await openSubmission(Buffer.from(examples[key], 'base64'), id, time, key, true)
  const log = [first]
  const advance = async (a: unknown, by: Role) =>
    log.push(await act(log.at(-1)!, a, by, time + log.length * 4 * 60_000, true))
  const deliver = async (k: string, when: number) =>
    log.push(
      await receive(log.at(-1)!, Buffer.from(examples[k], 'base64'), 'assistant', when, k, undefined, true),
    )
  if (stage === 'waiting' || stage === 'partial') {
    await advance({ type: 'send', body: first.state.analysis.draft, approve: true }, 'assistant')
    if (stage === 'partial') await deliver('M06-2', time + 40 * 60_000)
  } else if (stage === 'underwriting' || stage === 'quoted' || stage === 'correction' || stage === 'survey') {
    await advance(
      {
        type: 'handoff',
        ...(key === 'N02'
          ? {
              mailReview: {
                lines: ['M1.4'],
                reason: 'The open claim matches the loss run. Its reserve stays visible for James.',
              },
            }
          : {}),
        approve: true,
        value: first.state.analysis.amount,
        line: lines(first.state.messages[0]).find((l) => l.id === 'M1.3')!.id,
        reading: first.state.messages[0].reading.intent === 'same' ? 'same' : 'other',
        note:
          key === 'J01'
            ? 'The three sites total $9.8M. The first application shows $1M liability per occurrence.'
            : key === 'N02'
              ? 'Values are in thousands. The open pipe leak has a reserve. Please review both.'
              : key === 'N05'
                ? 'The Peoria location falls outside the demo state guide.'
                : 'The application and both rows reconcile. Claims history is current.',
      },
      'assistant',
    )
    if (stage === 'survey') await deliver('J01C', time + 35 * 60_000)
    if (stage === 'correction') await deliver('T02C', time + 65 * 60_000)
    if (stage === 'quoted') {
      await advance(
        {
          type: 'decision',
          action: 'quote',
          approve: true,
          reason:
            'The verified amount is within my authority. The locations and claims record support proceeding to a quote.',
        },
        'underwriter',
      )
      await advance(
        { type: 'notify', note: '', approve: true, receipt: log.at(-1)!.state.decisions.at(-1)!.receipt },
        'underwriter',
      )
    }
  }
  if (!(await validateTrail(log))) throw Error('Unexpected history')
  timeline.push(...log)
}
mkdirSync('server/generated', { recursive: true })
writeFileSync('server/generated/service-example.json', JSON.stringify(await buildServiceExample()))
writeFileSync('server/generated/initial.json', JSON.stringify(timeline))
writeFileSync('server/generated/mail.json', JSON.stringify(examples))
console.log(
  'Prepared',
  initial.length,
  'starting cases,',
  timeline.length,
  'snapshots and',
  Object.keys(examples).length,
  'synthetic mail files.',
)
