import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import shift from '../server/generated/service-example.json'
import { forecast, inspect, labelTime, type Label } from '../tools/pilotMeasures'
const sample = () => structuredClone({ format: 'tarnfield.observation.v2', ...shift })
test('Recompute the report instead of trusting a headline. Retain work for the same evidence together across reviewers.', () => {
  const item = sample()
  item.goals.share = 1
  item.goals.arrival.sameDay = 4
  const result = inspect(item)
  assert.equal(result.goals.share, 0.75)
  assert.equal(result.goals.arrival.sameDay, 2)
  assert.equal(result.reviews.length, 7)
  const large = result.reviews.find((x) => x.id === 'DAY-02')!
  assert.deepEqual(large.revisions, [2, 3, 4])
  assert.equal(large.ms, 21 * 60000)
  assert.equal(large.kind, 'guide')
  assert.equal(result.reviews.find((x) => x.id === 'DAY-07')?.kind, 'manual')
})
test('An independent reviewer can disagree with the sample guide. Unrated cases never silently become positive matches.', () => {
  const { reviews } = inspect(sample())
  const labels: Label[] = reviews.map(({ id, basis }) => ({ id, basis, target: 'unrated' }))
  const open = labelTime(reviews, labels)
  assert.deepEqual([open.lower, open.upper], [0, 1])
  const large = labels.find((x) => x.id === 'DAY-02')!
  large.target = 'other'
  const exception = labels.find((x) => x.id === 'DAY-03')!
  exception.target = 'pursue'
  const current = labelTime(reviews, labels)
  assert.equal(current.lower, 10 / 56)
  assert.equal(current.upper, 35 / 56)
  assert.equal(current.disputed, 31 * 60000)
  for (const r of labels) if (r.target === 'unrated') r.target = 'pursue'
  const complete = labelTime(reviews, labels)
  assert.equal(complete.lower, complete.upper)
  assert.equal(complete.lower, 35 / 56)
  assert.equal(labelTime([], []).lower, null)
  assert.throws(() => labelTime(reviews, [large, large]))
  assert.throws(() => labelTime(reviews, [{ ...large, basis: '0'.repeat(64) }]))
  assert.throws(() => labelTime(reviews, [{ ...large, id: 'DAY-03' }]))
})
test('Conflicting dates, duplicate rows, incompatible receipts or impossible time splits cannot be scored', () => {
  const changes: ((s: ReturnType<typeof sample>) => void)[] = [
    (s) => {
      s.rows.push(s.rows[0])
    },
    (s) => {
      s.rows[0].clock.received += 1
    },
    (s) => {
      Object.assign(s.rows[1].clock, {start: null})
    },
    (s) => {
      s.rows[2].clock.result = 'sameDay'
    },
    (s) => {
      s.rows[0].clock.receipt = 'PAS-OLD-02'
    },
    (s) => {
      s.rows[4].clock.answer = s.asOf
    },
    (s) => {
      s.rows[6].work[0].ms = -200
    },
    (s) => {
      s.rows[6].work[0].kind = 'guide'
    },
    (s) => {
      Object.assign(s.rows[6], {work:[...s.rows[6].work,...s.rows[6].work]})
    },
    (s) => {
      s.rows[2].id = '<script>'
    },
    (s) => {
      s.rows[2].allocation.exception++
    },
    (s) => {
      s.rows[2].clock.request = s.asOf
    },
    (s) => {
      s.asOf = 1
    },
  ]
  for (const change of changes) {
    const item = sample()
    change(item)
    assert.throws(() => inspect(item), String(change))
  }
})
test('No assumed model price or budget. Count retries per submission. Missing prices, zero volume and regressions stay visible.', () => {
  assert.deepEqual(forecast(1200, 45, null, 0, null, null), {
    before: 900,
    after: null,
    saved: null,
    count: 0,
    model: 0,
    total: null,
    unit: null,
  })
  assert.deepEqual(forecast(1200, 45, 35, 0.25, 0.1, 120), {
    before: 900,
    after: 700,
    saved: 200,
    count: 300,
    model: 30,
    total: 150,
    unit: 0.125,
  })
  assert.equal(forecast(1200, 45, 50, 0.1, null, 0).saved, -100)
  assert.equal(forecast(1200, 45, 50, 0.1, null, 0).total, null)
  assert.equal(forecast(0, 45, 50, 0.1, 0.1, 134).unit, null)
  assert.throws(() => forecast(50, 45, 50, -1, 0.1, 34))
})
