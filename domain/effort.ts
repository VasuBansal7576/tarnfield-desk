import { type Desk, type Role } from './model'
import { serviceClock, allocation, summarizeOutcomes } from './service'

export const IDLE_MS = 30_000
export type Effort = {
  caseId: string
  role: Role
  revision: number
  ms: number
  opens: number
  clicks: number
}
export type ActiveClock = { last: number; through: number }
export function sampleClock(clock: ActiveClock, now: number, kind: 'start' | 'activity' | 'tick' | 'pause') {
  const elapsed = Math.max(0, Math.min(clock.through, now) - clock.last)
  clock.last = now
  if (kind === 'pause') clock.through = now
  if (kind === 'start' || kind === 'activity') clock.through = now + IDLE_MS
  return elapsed
}
export function duration(ms: number | null) {
  if (ms == null) return '—'
  if (ms > 0 && ms < 1000) return '<1s'
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return seconds + 's'
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's'
  const hours = Math.floor(seconds / 3600)
  return hours >= 24
    ? Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h'
    : hours + 'h ' + (Math.floor(seconds / 60) % 60) + 'm'
}
export function effortSummary(
  data: Desk,
  observations: Effort[],
  now = data.serverTime ?? Math.max(...data.items.map((s) => s.updated)),
) {
  const rows = data.items
    .map((s) => {
      const visits = observations.filter((e) => e.caseId === s.id)
      const timeline = data.events.filter((e) => e.caseId === s.id).sort((a, b) => a.revision - b.revision)
      const history = timeline.filter((e) => !e.staged)
      const clock = serviceClock(s, now)
      const split = allocation(timeline, visits)
      const work = visits
        .filter((v) => v.ms > 0 && ['underwriter', 'senior', 'chief'].includes(v.role))
        .map((v) => {
          const event = timeline.find((e) => e.revision === v.revision)
          const route = event?.work?.owner === v.role ? event.work : null
          return {
            revision: v.revision,
            role: v.role,
            ms: v.ms,
            basis: route?.basis ?? event?.digest ?? null,
            kind: route?.kind ?? ('unknown' as const),
          }
        })
      const started = history.find((e) => e.revision === 1)?.time
      const firstTouch = history.find(
        (e) =>
          e.title === 'Verified and handed to underwriting' || e.title === 'Request sent to simulated broker',
      )
      const firstContact = history.find((e) => e.transfer?.destination === 'outbox')
      const firstResponse = history.find((e) => e.transfer?.kind === 'response' && e.time === clock.answer)
      const handoffs = history.filter((e) => e.title === 'Verified and handed to underwriting').length
      const requests = history.filter(
        (e) =>
          e.title === 'Request sent to simulated broker' ||
          e.title === 'Follow-up recorded for simulated broker',
      ).length
      const withdrawals = history.filter((e) => e.changes.some((x) => x.includes('earlier handoff'))).length
      const returns = history.filter((e) => e.title === 'Returned for another check').length
      const firstAskByTurn = new Map<number, number>()
      for (const sent of s.sent)
        if (history.some((e) => e.time === sent.time) && !firstAskByTurn.has(sent.turn))
          firstAskByTurn.set(sent.turn, sent.time)
      const waits = Array.from(firstAskByTurn).flatMap(([turn, time]) => {
        const response = s.messages[turn]?.receivedAt
        return response && response >= time ? [response - time] : []
      })
      const measured = visits.filter((v) => v.ms > 0 || v.clicks)
      return {
        id: s.id,
        name: s.analysis.insured,
        clock,
        allocation: split,
        work,
        elapsedToContact: started && firstContact ? firstContact.time - started : null,
        assistantMs: measured.filter((v) => v.role === 'assistant').reduce((n, v) => n + v.ms, 0),
        writerMs: measured
          .filter((v) => ['underwriter', 'senior', 'chief'].includes(v.role))
          .reduce((n, v) => n + v.ms, 0),
        clicks: measured.reduce((n, x) => n + x.clicks, 0),
        sources: measured.reduce((n, x) => n + x.opens, 0),
        actions: history.filter((e) => e.by !== 'intake').length,
        elapsedToAssistant: started && firstTouch ? firstTouch.time - started : null,
        elapsedToResponse: started && firstResponse ? firstResponse.time - started : null,
        brokerMs: waits.length ? waits.reduce((a, b) => a + b, 0) : null,
        requests,
        handoffs,
        withdrawals,
        returns,
        startedHere: !!started,
        observed: !!measured.length,
        modelAttempts: s.messages.filter((m) => m.reading.modelAttempted).length,
      }
    })
    .filter((x) => x.observed || x.actions || x.startedHere)
  const sum = (
    key:
      | 'assistantMs'
      | 'writerMs'
      | 'clicks'
      | 'sources'
      | 'requests'
      | 'handoffs'
      | 'withdrawals'
      | 'returns'
      | 'modelAttempts',
  ) => rows.reduce((n, row) => n + row[key], 0)
  return {
    rows,
    goals: summarizeOutcomes(rows.filter((row) => row.startedHere)),
    assistantMs: sum('assistantMs'),
    writerMs: sum('writerMs'),
    clicks: sum('clicks'),
    sources: sum('sources'),
    requests: sum('requests'),
    handoffs: sum('handoffs'),
    withdrawals: sum('withdrawals'),
    returns: sum('returns'),
    modelAttempts: sum('modelAttempts'),
  }
}
