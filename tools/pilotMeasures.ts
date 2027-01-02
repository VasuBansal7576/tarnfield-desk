/** Shared by the portable lab and tests. Desk observations are editable local
 * records. Recheck internal consistency without treating them as signed data. */
import { replyState, summarizeOutcomes, type Allocation } from '../domain/service'
import type { effortSummary } from '../domain/effort'

type Row = ReturnType<typeof effortSummary>['rows'][number]
type Input = { format: string; asOf: number; rows: Row[] }
export type Target = 'pursue' | 'other' | 'unrated'
export type Reading = { id: string; basis: string; revisions: number[]; kind: keyof Allocation; ms: number }
export type Label = { id: string; basis: string; target: Target }
const finite = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0
function valid(ok: unknown): asserts ok {
  if (!ok)
    throw Error(
      'Choose a complete Tarnfield observation file. The dates, case IDs and recorded minutes must agree.',
    )
}
const keys = ['guide', 'exception', 'manual', 'unknown'] as const
export function inspect(data: unknown) {
  const x = data as Input
  valid(
    x &&
      x.format === 'tarnfield.observation.v2' &&
      Number.isSafeInteger(x.asOf) &&
      x.asOf > 0 &&
      x.asOf < 8.64e15,
  )
  valid(Array.isArray(x.rows) && x.rows.length <= 1000)
  const ids = new Set<string>(),
    reviews: Reading[] = []
  const seen = new Map<string, Reading>()
  const rows = x.rows.filter((row) => {
    valid(row && typeof row.id === 'string' && /^[A-Z0-9-]{2,40}$/.test(row.id) && !ids.has(row.id))
    ids.add(row.id)
    valid(typeof row.startedHere === 'boolean')
    return row.startedHere
  })
  for (const r of rows) {
    const c = r.clock
    valid(
      c &&
        finite(c.received) &&
        c.received <= x.asOf &&
        ['arrival', 'later', 'unresolved', 'unknown'].includes(c.cohort),
    )
    valid(
      [c.start, c.request, c.answer].every(
        (t) => t === null || (Number.isSafeInteger(t) && t >= c.received && t <= x.asOf),
      ),
    )
    valid(typeof c.paused === 'boolean' && (c.request === null || c.answer === null || c.answer >= c.request))
    valid(c.result === replyState(c.start, c.answer, x.asOf))
    valid(
      (c.cohort === 'arrival' && c.readyRev === 1 && c.mail === 1 && c.start === c.received) ||
        (c.cohort === 'later' &&
          c.readyRev !== null &&
          Number.isInteger(c.readyRev) &&
          c.readyRev > 1 &&
          c.start !== null &&
          c.mail !== null &&
          c.mail >= 1) ||
        (['unresolved', 'unknown'].includes(c.cohort) &&
          c.start === null &&
          c.readyRev === null &&
          c.mail === null),
    )
    valid(
      c.answer === null
        ? c.outcome === null && c.receipt === null
        : c.start !== null &&
            c.answer >= c.start &&
            !c.paused &&
            ['quote', 'decline'].includes(c.outcome ?? '') &&
            typeof c.receipt === 'string' &&
            c.receipt.startsWith('PAS-' + r.id.replace('TF-', '') + '-'),
    )
    valid([c.currentFit, c.initialFit].every((k) => k === null || k === 'guide' || k === 'exception'))
    valid((c.initialFit !== null) === (c.start !== null))
    valid(
      Array.isArray(r.work) &&
        r.work.length <= 100 &&
        r.allocation &&
        finite(r.writerMs) &&
        finite(r.assistantMs),
    )
    const amounts: Allocation = { guide: 0, exception: 0, manual: 0, unknown: 0 }
    const versions = new Set<number>()
    for (const w of r.work) {
      valid(
        w &&
          Number.isInteger(w.revision) &&
          w.revision >= 1 &&
          w.revision <= 100 &&
          !versions.has(w.revision),
      )
      versions.add(w.revision)
      valid(['underwriter', 'senior', 'chief'].includes(w.role) && keys.includes(w.kind))
      valid(finite(w.ms) && w.ms > 0 && w.ms < 1e12 && (w.basis === null || /^[a-f0-9]{64}$/.test(w.basis)))
      amounts[w.kind] += w.ms
      const basis = w.basis ?? 'unknown-' + w.revision
      const key = r.id + '/' + basis
      let entry = seen.get(key)
      if (!entry) {
        entry = { id: r.id, basis, revisions: [], kind: w.kind, ms: 0 }
        seen.set(key, entry)
        reviews.push(entry)
      }
      valid(entry.kind === w.kind)
      entry.ms += w.ms
      entry.revisions.push(w.revision)
    }
    valid(keys.every((k) => finite(r.allocation[k]) && Math.abs(amounts[k] - r.allocation[k]) < 0.01))
    valid(Math.abs(r.writerMs - Object.values(amounts).reduce((a, b) => a + b, 0)) < 0.01)
  }
  return {
    rows,
    reviews,
    asOf: x.asOf,
    excluded: x.rows.length - rows.length,
    // Always calculate from the case records. Do not trust an imported headline.
    goals: summarizeOutcomes(rows),
  }
}
export function labelTime(reviews: Reading[], labels: Label[]) {
  const seen = new Map<string, Target>()
  const choices = new Set(reviews.map((r) => r.id + '/' + r.basis))
  valid(Array.isArray(labels) && labels.length <= choices.size)
  for (const entry of labels) {
    valid(
      entry &&
        typeof entry.id === 'string' &&
        typeof entry.basis === 'string' &&
        ['pursue', 'other', 'unrated'].includes(entry.target),
    )
    const key = entry.id + '/' + entry.basis
    valid(choices.has(key) && !seen.has(key))
    seen.set(key, entry.target)
  }
  const result = { pursue: 0, other: 0, unrated: 0 }
  let disputed = 0
  for (const r of reviews) {
    const label = seen.get(r.id + '/' + r.basis) ?? 'unrated'
    result[label] += r.ms
    if (
      label !== 'unrated' &&
      (r.kind === 'guide' || r.kind === 'exception') &&
      (label === 'pursue') !== (r.kind === 'guide')
    )
      disputed += r.ms
  }
  const total = result.pursue + result.other + result.unrated
  return {
    ...result,
    disputed,
    total,
    lower: total ? result.pursue / total : null,
    upper: total ? (result.pursue + result.unrated) / total : null,
  }
}

/** Costs belong to an illustrative scenario. Blank fields remain unknown. */
export function forecast(
  volume: number | null,
  base: number | null,
  trial: number | null,
  calls: number | null,
  price: number | null,
  fixed: number | null,
) {
  for (const x of [volume, base, trial, calls, price, fixed]) valid(x === null || (finite(x) && x <= 1e6))
  valid(volume === null || Number.isInteger(volume))
  const before = volume !== null && base !== null ? (volume * base) / 60 : null
  const after = volume !== null && trial !== null ? (volume * trial) / 60 : null
  const count = volume !== null && calls !== null ? volume * calls : null
  const model = count === 0 ? 0 : count !== null && price !== null ? count * price : null
  const total = model !== null && fixed !== null ? model + fixed : null
  return {
    before,
    after,
    saved: before !== null && after !== null ? before - after : null,
    count,
    model,
    total,
    unit: total !== null && volume ? total / volume : null,
  }
}
