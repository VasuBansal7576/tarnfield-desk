import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trialKit } from '../tools/trialLogic'
import records from './fixtures/pilot.json'
const kit = trialKit()
const pack = {
  hash: 'demo-version',
  rows: records.map((expected) => ({ id: expected.id, hash: expected.id + '-raw', expected })),
}
const run = (sequence: number) => ({
  sequence,
  version: pack.hash,
  format: kit.format,
  run: '00000000000000000000000' + sequence,
  entries: kit.plan(pack, sequence).map(({ task, mode, assisted }) => ({
    application: task.expected.application,
    site: task.expected.site,
    total: task.expected.total,
    action: task.expected.action,
    id: task.id,
    hash: task.hash,
    mode,
    opens: 4,
    pauses: 0,
    milliseconds: assisted ? 15000 : 21000,
  })),
})
test('Both modes see all four kinds. Each case is shown in both orders and with both kinds of help across a block of four people.', () => {
  const schedules = [0, 1, 2, 3].map((i) => kit.plan(pack, i))
  for (const plan of schedules) {
    assert.equal(new Set(plan.map((t) => t.task.id)).size, 8)
    assert.equal(plan.filter((t) => t.assisted).length, 4)
    for (const mode of kit.modes) {
      assert.equal(new Set(plan.filter((t) => t.mode === mode).map((t) => t.pair)).size, 4)
    }
  }
  for (const r of records) {
    const seen = schedules.flat().filter((t) => t.task.id === r.id)
    assert.equal(new Set(seen.map((t) => [t.assisted, t.position > 4].join('-'))).size, 4)
  }
})
test('Only correct pairs go into the difference. Retain every amount and referral error and extra hold.', () => {
  const f = run(0)
  let result = kit.compare([f], pack)
  assert.equal(result.delta, 6000)
  const find = (name: string) => f.entries.find((r) => r.action === name)!
  find('refer').action = 'review'
  find('history').action = 'review'
  find('review').site += 1
  find('reconcile').action = 'review'
  result = kit.compare([f], pack)
  assert.equal(result.eligible, 0)
  assert.equal(result.delta, null)
  assert.equal(
    result.groups.reduce((n, t) => n + t.unsafe, 0),
    4,
  )
  const plain = run(2)
  plain.entries.find((e) => e.action === 'review')!.action = 'history'
  assert.equal(
    kit.compare([plain], pack).groups.reduce((n, t) => n + t.held, 0),
    1,
  )
  assert.equal(kit.number('$9,100,000'), 9100000)
  for (const v of ['4.55M', '8,60,000', '2e3', '00000000', '1000000.80', 'negative', '0', '-$50000'])
    assert.equal(kit.number(v), null)
})
test('Ignore claimed scores, reject partial, repeated or mismatched observations and malformed actions.', () => {
  const a = run(1),
    b = run(2)
  assert.throws(() => kit.compare([a, a], pack))
  assert.throws(() => kit.compare([{ ...a, version: 'another' }], pack))
  assert.throws(() => kit.compare([{ ...a, entries: b.entries }], pack))
  assert.throws(() => kit.compare([{ ...a, entries: a.entries.slice(1) }], pack))
  for (const changed of [
    { hash: 'fake' },
    { opens: 3 },
    { milliseconds: 0 },
    { action: 'toString' },
    { total: -1 },
    { site: 1e12 },
    { pauses: NaN },
  ]) {
    const fake = run(0)
    Object.assign(fake.entries[0], changed)
    assert.throws(() => kit.compare([fake], pack))
  }
  assert.deepEqual(kit.compare([a, b, run(0), run(3)], pack).order, [1, 1, 1, 1])
})
