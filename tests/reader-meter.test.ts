import test from 'node:test'
import assert from 'node:assert/strict'
import { readUsage, countRun } from '../agent/meter'
test('Local model summaries distinguish briefs, queries and failures without storing file data', () => {
  const start = readUsage(null)
  const brief = countRun(start, { search: false, elapsed: 36, compared: 18 })
  const search = countRun(brief, { search: true, elapsed: 105, compared: 34 })
  const end = countRun(search)
  assert.deepEqual(end, { briefs: 1, searches: 1, elapsedMs: 141, comparisons: 52, failures: 1 })
  assert.deepEqual(readUsage(JSON.stringify({ ...end, query: 'Do not retain this', policyId: 'demo' })), end)
  assert.deepEqual(readUsage('broken'), start)
  assert.deepEqual(readUsage(JSON.stringify({ ...end, briefs: -3 })), start)
  assert.deepEqual(readUsage('null'), start)
  assert.equal(start.briefs, 0)
})
