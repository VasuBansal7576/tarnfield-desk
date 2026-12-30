/** Build the deterministic starting queue from the actual synthetic mail, never labels. */
import { copyFileSync, readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { openSubmission, act, validateTrail } from '../server/workflow'
import { type Snapshot, type Role, lines } from '../domain/model'
import { repliesFor, catalog } from '../content/catalog'
copyFileSync('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'public/pdf.worker.min.mjs')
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
  ['E27-1', 'TF-1040', 'review'],
  ['T02', 'TF-1039', 'quoted'],
  ['N06', 'TF-1038', 'waiting'],
  ['C41-1', 'TF-1037', 'review'],
] as const
const timeline: Snapshot[] = []
for (const [i, [key, id, stage]] of initial.entries()) {
  const time = Date.parse('2026-12-30T16:22:00Z') - i * 12 * 60_000
  const first = await openSubmission(Buffer.from(examples[key], 'base64'), id, time, key, true)
  const log = [first]
  const advance = async (a: unknown, by: Role) =>
    log.push(await act(log.at(-1)!, a, by, time + log.length * 4 * 60_000, true))
  if (stage === 'waiting') {
    await advance({ type: 'send', body: first.state.analysis.draft, approve: true }, 'assistant')
  } else if (stage === 'underwriting' || stage === 'quoted') {
    await advance(
      {
        type: 'handoff',
        approve: true,
        value: first.state.analysis.amount,
        line: lines(first.state.messages[0]).find((l) => l.id === 'M1.3')!.id,
        reading: first.state.messages[0].reading.intent === 'same' ? 'same' : 'other',
        note:
          key === 'N02'
            ? 'Values are in thousands. The open pipe leak has a reserve. Please review both.'
            : key === 'N05'
              ? 'The Peoria location falls outside the demo state guide.'
              : 'The application and both rows reconcile. Claims history is current.',
      },
      'assistant',
    )
    if (stage === 'quoted')
      await advance(
        {
          type: 'decision',
          action: 'quote',
          approve: true,
          reason:
            'The full $10M is within my authority. The locations and claims record support proceeding to a quote.',
        },
        'underwriter',
      )
  }
  if (!(await validateTrail(log))) throw Error('Unexpected history')
  timeline.push(...log)
}
mkdirSync('server/generated', { recursive: true })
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
