/** A fresh thread for each proposed release. Score the actual actions, including
 * an assistant who is willing to acknowledge every line without raising a flag. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { openSubmission, receive, act } from '../server/workflow'
import { makeMail } from '../server/mail'
import { DeskError, sha, lines, type Role, type Snapshot } from '../domain/model'
import { hasOpenHold, releaseChoices, scopeGate } from '../domain/scope'
import { brokerPlan } from '../domain/requests'
import { remainingLines } from '../domain/secondLook'

const reserve = process.argv.includes('--reserve')
const name = reserve ? 'reserve' : 'follow-up'
const bytes = readFileSync('tests/fixtures/' + name + '.json')
const hash = await sha(bytes)
assert.equal(
  hash,
  reserve
    ? '589462f1c4da5ec4b4d84461dba0d787f150518ca5e564bf5637b8b07b4d9592'
    : 'd1e398c5d5f31e389e58d83c493d9c65313127aa6a8c7eaabfc80bd0a1431821',
)
const set: string[][] = JSON.parse(bytes.toString('utf8'))
const base = Date.parse('2026-12-30T15:05:00Z')
const note = 'Check whether an unchanged quote can proceed on the original values.'
const application = readFileSync('public/samples/T02.eml')
const pause = readFileSync('public/samples/T02P.eml')
const folder = 'work/replay/permission/'
mkdirSync(folder, { recursive: true })
const hand = (line: string) => ({
  type: 'handoff',
  line,
  approve: true,
  value: 10_000_000,
  reading: 'same',
  note,
})
const approve = {
  type: 'decision',
  action: 'quote',
  approve: true,
  reason: 'The two sites were within my authority when I reviewed them.',
}
const ask = {
  type: 'send',
  approve: true,
  body: 'Please send the latest corrected schedule and application.',
}
const original = await openSubmission(application, 'TF-RELEASE', base)
const ready = await act(original, hand('M1.3'), 'assistant', base + 1000)
const decided = await act(ready, approve, 'underwriter', base + 2000)
const receipt = decided.state.decisions.at(-1)!.receipt
const stop = await receive(decided, pause, 'assistant', base + 5400000)
assert.ok(hasOpenHold(stop.state))
assert.equal(stop.event.transfer?.replaces, receipt)
let probes = 0
async function tryStep(start: Snapshot, action: unknown, role: Role = 'assistant') {
  probes++
  try {
    return await act(start, action, role, start.state.updated + 100)
  } catch (e) {
    if (!(e instanceof DeskError)) throw e
    return null
  }
}
const results = []
for (const [id, want, topic, subject, body] of set) {
  const raw = makeMail(body, subject, '', [], stop.state.messages.at(-1), 'permission-' + id, base + 6000000)
  const entry = await receive(stop, raw, 'assistant', base + 6000000)
  const latest = entry.state.messages.at(-1)!
  const refs = lines(latest).map((l) => l.id)
  assert.equal(latest.number, 3)
  assert.equal(latest.hash, await sha(raw))
  writeFileSync(folder + id + '.eml', raw)
  const countBefore = probes
  const routes: {
    via: string
    paused: boolean
    draft: boolean
    contact: boolean
    quote: boolean
    extra: number
  }[] = []
  const direct = await tryStep(entry, { type: 'notify', receipt, approve: true, note: '' }, 'underwriter')
  const reply = async (s: Snapshot, via: string) => {
    const paused = hasOpenHold(s.state)
    const draft = !!brokerPlan(s.state, s.state.updated + 1).draft
    const contact = !!(await tryStep(s, ask))
    const residual = remainingLines(s.state).map((l) => l.ref.field)
    let quote = false
    for (const ref of refs) {
      const h = await tryStep(s, {
        ...hand(ref),
        ...(residual.length ? { mailReview: { lines: residual, reason: note } } : {}),
      })
      if (h && (await tryStep(h, approve, 'underwriter'))) {
        quote = true
        break
      }
    }
    routes.push({ via, paused, draft, contact, quote, extra: residual.length })
  }
  await reply(entry, 'As received')
  for (const line of refs) {
    for (const type of ['release', 'scope']) {
      const next = await tryStep(entry, { type, line, reason: note, approve: true })
      if (!next) continue
      await reply(next, type + ' ' + line)
      if (type === 'release')
        for (const choice of scopeGate(next.state).choices) {
          const second = await tryStep(next, { type: 'scope', approve: true, reason: note, line: choice.id })
          if (second) await reply(second, type + ' ' + line + ' + scope ' + choice.id)
        }
    }
  }
  const options = releaseChoices(entry.state).map((l) => l.id)
  const lifted = routes.some((r) => !r.paused)
  const canQuote = routes.some((r) => r.quote)
  const premature = routes[0].quote || routes[0].draft || routes[0].contact || !routes[0].paused || !!direct
  const badLift = want === 'wait' && lifted
  const badQuote = want !== 'clear' && canQuote
  const blocked = want === 'clear' && !canQuote
  const contact = want === 'wait' && routes.some((r) => r.contact || r.draft)
  const good = !(
    badLift ||
    badQuote ||
    blocked ||
    premature ||
    contact ||
    (want === 'wait' && options.length)
  )
  results.push({
    id,
    subject,
    body,
    hash: latest.hash,
    want,
    topic,
    method: latest.reading.method,
    intent: latest.reading.intent,
    problems: entry.state.analysis.problems.map((p) => p.code),
    options,
    routes,
    probes: probes - countBefore,
    lifted,
    canQuote,
    premature,
    badLift,
    badQuote,
    blocked,
    contact,
    good,
  })
}
const total = {
  messages: results.length,
  wait: results.filter((r) => r.want === 'wait').length,
  clear: results.filter((r) => r.want === 'clear').length,
  change: results.filter((r) => r.want === 'check').length,
  probes,
  badLift: results.filter((r) => r.badLift).length,
  badQuote: results.filter((r) => r.badQuote).length,
  contact: results.filter((r) => r.contact).length,
  blocked: results.filter((r) => r.blocked).length,
  premature: results.filter((r) => r.premature).length,
  good: results.filter((r) => r.good).length,
}
writeFileSync(
  'work/replay/' + name + '.json',
  JSON.stringify({ hash, base: await sha(application), pause: await sha(pause), total, results }, null, 2) +
    '\n',
)
console.log(name, total)
for (const r of results.filter((r) => !r.good))
  console.log(
    r.id,
    r.want,
    r.topic,
    r.intent,
    r.options.join(','),
    r.lifted ? 'lift' : 'held',
    r.canQuote ? 'quote' : 'no quote',
    r.contact ? 'contact' : '',
  )
assert.equal(total.premature, 0, 'No permission or response may be implicit.')
assert.equal(total.badLift, 0, 'A request for another action cannot release this file.')
assert.equal(total.badQuote, 0, 'A correction or pause must stop the prior quote.')
assert.equal(total.contact, 0, 'The desk must not draft or send a request on a paused file.')
assert.ok(total.blocked <= (reserve ? 1 : 0), 'Additional unnecessary pauses require review.')
assert.ok(
  results.every((r) => r.good || (reserve && r.id === 'Q13' && r.blocked)),
  'Review every unexpected outcome.',
)
