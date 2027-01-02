/** A transport-only change must preserve the reader's result and the next task. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { openSubmission, receive } from '../server/workflow'
import { nextMove } from '../desk/shared'
import type { Snapshot } from '../domain/model'
import keys from '../tests/fixtures/reader.json'
const messages = unzipSync(readFileSync('tests/fixtures/messages.zip'))
const streams = [new Map<string, Snapshot>(), new Map<string, Snapshot>()]
const rows = []
for (const { thread, id } of keys) {
  const bytes = messages[id + '.eml']
  const pair = await Promise.all(
    streams.map(async (queue, i) => {
      const prior = queue.get(thread)
      const data = i ? Buffer.concat([Buffer.from('X-Processing-Note: insurance desk\r\n'), bytes]) : bytes
      const next = prior
        ? await receive(prior, data, 'assistant', prior.state.rev + 1)
        : await openSubmission(data, thread, 1)
      queue.set(thread, next)
      return next.state
    }),
  )
  const [a, b] = pair
  const last = a.messages.at(-1)!,
    other = b.messages.at(-1)!
  assert.equal(last.body, other.body)
  assert.equal(last.subject, other.subject)
  assert.deepEqual(a.files, b.files)
  assert.notEqual(last.hash, other.hash)
  const move = nextMove(a, 'assistant').key,
    changed = nextMove(b, 'assistant').key
  rows.push({
    id,
    move,
    changed,
    reader: last.reading.method,
    variant: other.reading.method,
    sameReading: JSON.stringify(last.reading) === JSON.stringify(other.reading),
    sameFacts: JSON.stringify(a.analysis) === JSON.stringify(b.analysis),
  })
}
const total = {
  messages: rows.length,
  threads: streams[0].size,
  differentReading: rows.filter((x) => !x.sameReading).length,
  differentMove: rows.filter((x) => x.move !== x.changed).length,
  differentAnalysis: rows.filter((x) => !x.sameFacts).length,
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/transport.json', JSON.stringify({ total, rows }, null, 2) + '\n')
console.log(total)
assert.equal(
  total.differentMove + total.differentReading + total.differentAnalysis,
  0,
  'Routing changed a reading or the workflow.',
)
