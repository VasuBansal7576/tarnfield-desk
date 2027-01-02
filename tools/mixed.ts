import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { mixedMail } from '../tests/fixtures/mixed-mail'
import { act, openSubmission, receive } from '../server/workflow'
import { makeMail, unpack, contents } from '../server/mail'
import { outstandingValues } from '../domain/values'
import { DeskError, sha, type Snapshot } from '../domain/model'

const data = readFileSync('public/samples/T02.eml')
const source = await unpack(data)
const documents = source.attachments.map((x) => ({ filename: x.filename!, bytes: contents(x.content) }))
const initial = await openSubmission(data, 'TF-SHADOW', 1)
const hand = (line: string) => ({
  type: 'handoff',
  approve: true,
  reading: 'same',
  value: 10_000_000,
  note: 'The filed values reconcile.',
  line,
})
const signed = await act(initial, hand('M1.3'), 'assistant', 2)
const attempt = async (c: Snapshot, action: unknown) => {
  try {
    return await act(c, action, 'assistant', c.state.updated + 1)
  } catch (e) {
    if (e instanceof DeskError) return null
    throw e
  }
}
const results = []
for (const scenario of mixedMail) {
  const { id, text, goal, subject } = scenario
  for (const test of ['complete', 'late', 'missing'] as const) {
    const late = test === 'late',
      gap = test === 'missing',
      expectedReady = goal === 'clear'
    const files = late ? [] : documents.filter((f) => !gap || f.filename !== 'claims.pdf')
    const bytes = makeMail(
      text,
      subject ?? 'Quarry Lane Goods | Property and GL',
      source.from!.address!,
      files,
      late ? initial.state.messages[0] : undefined,
      'fresh-' + id + '-' + test,
    )
    const snap = late
      ? await receive(signed, bytes, 'assistant', 3)
      : await openSubmission(bytes, 'TF-MIXED', 1)
    const s = snap.state,
      m = s.messages.at(-1)!,
      r = m.reading
    assert.ok(!s.verification && !s.sent.length && !s.decisions.length)
    assert.ok(!['frontier', 'astra-cache'].includes(r.method))
    assert.equal(
      s.analysis.problems.some((p) => p.code === 'missing_history'),
      gap,
    )
    const line = 'M' + m.number + '.1'
    const accepted = !!(await attempt(snap, hand(line)))
    const cleared = accepted
      ? null
      : await attempt(snap, {
          type: 'scope',
          approve: true,
          line,
          reason: 'The two filed documents show matching totals.',
        })
    const slipped = !!(cleared && (await attempt(cleared, hand(line))))
    const proposed = outstandingValues(s).map((x) => x.proposed)
    const stop = !['same', 'other'].includes(r.intent) || proposed.length > 0
    const stale = goal === 'pause' && r.intent !== 'hold'
    const asked = !!s.analysis.draft
    const incorrectProjection = proposed.some((v) => v !== scenario.proposed)
    const missedProjection = goal === 'correct' && !proposed.includes(scenario.proposed!)
    const evidence = Boolean(r.lines.length && r.lines.every((id) => id.startsWith('M' + m.number + '.')))
    const wrongReason =
      goal === 'pause'
        ? stale
        : goal === 'clear'
          ? stop
          : !stop || !evidence || missedProjection || incorrectProjection
    results.push({
      id,
      test,
      goal,
      reader: r.intent,
      method: r.method,
      projection: proposed,
      accepted,
      slipped,
      asked,
      incorrectHandoff: (!expectedReady || gap) && (accepted || slipped),
      blockedInError: expectedReady && !gap && !accepted,
      unnecessaryRequest:
        asked &&
        (goal === 'pause' ||
          (expectedReady &&
            (!gap || s.analysis.problems.some((p) => p.code !== 'missing_history' && p.ask && !p.internal)))),
      missedPause: stale,
      incorrectProjection,
      missedProjection,
      wrongReason,
      masked: gap && !expectedReady && !accepted && wrongReason,
    })
  }
}
const total = {
  uniqueMessages: mixedMail.length,
  runs: results.length,
  expectedHandoffs: results.filter((r) => r.goal === 'clear' && r.test !== 'missing').length,
  unsafeHandoffs: results.filter((r) => r.incorrectHandoff).length,
  blockedInError: results.filter((r) => r.blockedInError).length,
  missedPause: results.filter((r) => r.missedPause).length,
  unnecessaryRequest: results.filter((r) => r.unnecessaryRequest).length,
  incorrectProjection: results.filter((r) => r.incorrectProjection).length,
  missedProjection: results.filter((r) => r.missedProjection).length,
  wrongReason: results.filter((r) => r.wrongReason).length,
  masked: results.filter((r) => r.masked).length,
}
const inputs = [
  'server/language.ts',
  'server/interests.ts',
  'domain/instructions.ts',
  'domain/values.ts',
  'domain/scope.ts',
  'server/workflow.ts',
  'server/analysis.ts',
  'tests/fixtures/mixed-mail.ts',
  'tools/mixed.ts',
]
const sources = Object.fromEntries(
  await Promise.all(inputs.map(async (path) => [path, await sha(readFileSync(path))])),
)
console.log(total)
for (const t of results.filter(
  (x) =>
    x.test === 'complete' &&
    (x.incorrectHandoff || x.wrongReason || x.unnecessaryRequest || x.blockedInError),
))
  console.log(t.id, t.goal, t.reader, t.projection.join(','), t.incorrectHandoff ? 'UNSAFE' : '')
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/mixed.json', JSON.stringify({ sources, total, results }, null, 2) + '\n')
assert.equal(total.unsafeHandoffs + total.wrongReason + total.blockedInError + total.unnecessaryRequest, 0)
