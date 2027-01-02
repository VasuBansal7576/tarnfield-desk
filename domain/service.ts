import { calendarDay } from './clock'
import { firstResponse, settled } from './delivery'
import { hasOpenHold } from './scope'
import { type Submission, type Writer, type EventRecord } from './model'

export type Fit = 'guide' | 'exception'
export type CompletePacket = {
  /** Time of incoming evidence, never the later timestamp of a reviewer action. */
  time: number
  turn: number
  revision: number
  fit: Fit
}
export type Work = {
  owner: Writer
  kind: Fit | 'manual'
  basis?: string
}
export type Allocation = Record<Work['kind'] | 'unknown', number>

export function packetFit(s: Submission): Fit | null {
  if (s.analysis.problems.length || !s.analysis.minimum || !s.analysis.amount || hasOpenHold(s)) return null
  return s.analysis.exceptions.length ? 'exception' : 'guide'
}

/** Preserve the first qualifying arrival across later changes, even if withdrawn.
 * Never infer a legacy arrival from today's version of a file. */
export function capturePacket(s: Submission, prior?: Submission) {
  if (prior && prior.firstComplete !== null) return prior.firstComplete
  const fit = packetFit(s)
  const message = s.messages.at(-1)
  if (!fit || !message || s.stage === 'waiting' || s.stage === 'manual') return null
  return { time: message.receivedAt ?? s.received, turn: message.number, revision: s.rev, fit }
}

/** Authority and appetite are independent. A $30M file can still fit the guide. */
export function assignment(s: Submission): Work | undefined {
  if (s.owner === 'assistant' || s.owner === 'auditor' || settled(s)) return
  const kind = s.stage === 'manual' || !s.verification ? 'manual' : (packetFit(s) ?? 'manual')
  return { owner: s.owner, kind, ...(s.verification ? { basis: s.verification.basis } : {}) }
}

export type ServiceWindow = 'arrival' | 'later' | 'unresolved' | 'unknown'
export type ReplyState = 'sameDay' | 'due' | 'late' | 'overdue' | 'unavailable'
export function replyState(start: number | null, end: number | null, now: number): ReplyState {
  if (start === null || start > now || (end !== null && (end < start || end > now))) return 'unavailable'
  const same = calendarDay(start) === calendarDay(end ?? now)
  return end === null ? (same ? 'due' : 'overdue') : same ? 'sameDay' : 'late'
}

export function serviceClock(s: Submission, now: number) {
  const ready = s.firstComplete
  const cohort: ServiceWindow =
    ready === undefined ? 'unknown' : !ready ? 'unresolved' : ready.revision === 1 ? 'arrival' : 'later'
  const answer = firstResponse(s) ?? null
  const start = ready?.time ?? null
  return {
    cohort,
    received: s.received,
    start,
    readyRev: ready?.revision ?? null,
    mail: ready?.turn ?? null,
    initialFit: ready?.fit ?? null,
    currentFit: packetFit(s),
    request: s.sent[0]?.time ?? null,
    answer,
    outcome: answer != null ? (s.notification?.outcome ?? null) : null,
    receipt: answer != null ? (s.notification?.receipt ?? null) : null,
    paused: hasOpenHold(s),
    result: replyState(start, answer, now),
  }
}

export type ClockRow = ReturnType<typeof serviceClock>
export function allocation(
  history: EventRecord[],
  visits: { role: string; revision: number; ms: number }[],
): Allocation {
  const at = new Map(history.map((e) => [e.revision, e.work]))
  const total: Allocation = { guide: 0, exception: 0, manual: 0, unknown: 0 }
  for (const v of visits) {
    if (!['underwriter', 'senior', 'chief'].includes(v.role)) continue
    const entry = at.get(v.revision)
    total[entry && entry.owner === v.role ? entry.kind : 'unknown'] += v.ms
  }
  return total
}

export type OutcomeRow = { clock: ClockRow; allocation: Allocation }
export function summarizeOutcomes(rows: OutcomeRow[]) {
  const time: Allocation = { guide: 0, exception: 0, manual: 0, unknown: 0 }
  for (const r of rows)
    for (const key of Object.keys(time) as (keyof Allocation)[]) time[key] += r.allocation[key]
  const all = Object.values(time).reduce((a, b) => a + b, 0)
  function count(group: ServiceWindow) {
    const cases = rows.filter((r) => r.clock.cohort === group)
    const n = (key: ReplyState) => cases.filter((r) => r.clock.result === key).length
    return {
      total: cases.length,
      sameDay: n('sameDay'),
      due: n('due'),
      late: n('late'),
      overdue: n('overdue'),
      unavailable: n('unavailable'),
      paused: cases.filter((r) => r.clock.paused).length,
      rate: cases.length ? n('sameDay') / cases.length : null,
    }
  }
  return {
    arrival: count('arrival'),
    later: count('later'),
    unresolved: count('unresolved').total,
    unknown: count('unknown').total,
    requested: rows.filter((r) => r.clock.request !== null).length,
    time,
    all,
    share: all ? time.guide / all : null,
  }
}
