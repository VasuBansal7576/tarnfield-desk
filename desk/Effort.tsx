'use client'
import { useEffect, useSyncExternalStore } from 'react'
import { Activity, Clock3, ArrowRight } from 'lucide-react'
import { settled } from '../domain/delivery'
import { useLocalUsage } from './usage'
import { OutcomeReport } from './OutcomeReport'
import { type Desk } from '../domain/model'
import { sampleClock, duration, effortSummary, type Effort } from '../domain/effort'
import { useWorkspace, type Area, type Popup } from './shared'

const storageKey = (run: string) => 'tarnfield:effort:' + run
function stored(run: string) {
  try {
    return sessionStorage.getItem(storageKey(run)) || '[]'
  } catch {
    return '[]'
  }
}
function subscribe(listener: () => void) {
  window.addEventListener('tarnfield-effort', listener)
  return () => window.removeEventListener('tarnfield-effort', listener)
}
function read(run: string, value = stored(run)): Effort[] {
  try {
    const rows = JSON.parse(value)
    if (!Array.isArray(rows)) return []
    return rows.filter(
      (r) =>
        r &&
        typeof r.caseId === 'string' &&
        typeof r.role === 'string' &&
        [r.revision, r.ms, r.opens, r.clicks].every((n) => Number.isFinite(n) && n >= 0),
    )
  } catch {
    return []
  }
}
/** Only numeric counts by case, revision and demo role. No keystrokes,
 * coordinates, text, broker identities or time data are sent to the server. */
export function useActiveReview(
  data: Desk | null,
  id: string,
  area: Area,
  panel: Popup,
  busy: boolean,
  mobileList: boolean,
) {
  const s = data?.items.find((x) => x.id === id)
  const run = data?.run,
    role = data?.role,
    revision = s?.rev
  const eligible =
    !!s &&
    role === s.owner &&
    role !== 'auditor' &&
    area === 'inbox' &&
    !busy &&
    !settled(s) &&
    (!panel || !['new', 'reply', 'role', 'reset', 'guide', 'priority', 'more'].includes(panel))
  useEffect(() => {
    if (!run || !id || !role || !revision || !eligible) return
    const rows = read(run)
    const row: Effort = rows.find((v) => v.caseId === id && v.revision === revision && v.role === role) ?? {
      caseId: id,
      role,
      revision,
      ms: 0,
      opens: 0,
      clicks: 0,
    }
    if (!rows.includes(row)) rows.push(row)
    const start = performance.now()
    const clock = { last: start, through: start }
    const active = () =>
      !document.hidden &&
      document.hasFocus() &&
      (!mobileList || !window.matchMedia('(max-width: 760px)').matches)
    const save = () => {
      try {
        sessionStorage.setItem(storageKey(run), JSON.stringify(rows))
        window.dispatchEvent(new Event('tarnfield-effort'))
      } catch {
        /* Best effort on devices that allow no storage. */
      }
    }
    const tick = (kind: 'tick' | 'pause' | 'activity' | 'start') => {
      row.ms += sampleClock(clock, performance.now(), kind)
      if (kind === 'pause' || kind === 'tick') save()
    }
    const focus = () => tick(active() ? 'start' : 'pause')
    const pause = () => tick('pause')
    const input = (e: Event) => {
      if (!active() || !(e.target instanceof Element) || !e.target.closest('.workspace,dialog')) return
      tick('activity')
      if (e.type === 'click') {
        row.clicks++
        if (e.target.closest('.sourceLink,.version-source,[data-source],.datum button')) row.opens++
        save()
      }
    }
    focus()
    const interval = setInterval(() => tick(active() ? 'tick' : 'pause'), 5000)
    const events = ['click', 'keydown', 'wheel', 'touchstart', 'pointerdown']
    for (const name of events) document.addEventListener(name, input, { passive: true, capture: true })
    window.addEventListener('focus', focus)
    window.addEventListener('blur', pause)
    window.addEventListener('pagehide', pause)
    document.addEventListener('visibilitychange', focus)
    return () => {
      clearInterval(interval)
      for (const name of events) document.removeEventListener(name, input, true)
      window.removeEventListener('focus', focus)
      window.removeEventListener('blur', pause)
      window.removeEventListener('pagehide', pause)
      document.removeEventListener('visibilitychange', focus)
      pause()
    }
  }, [run, id, role, revision, eligible, mobileList])
}

export function EffortReport() {
  const { data, choose, now } = useWorkspace()
  // Include the last foreground interval saved as the user leaves the inbox.
  const snapshot = useSyncExternalStore(
    subscribe,
    () => stored(data.run),
    () => '[]',
  )
  const localReader = useLocalUsage(data.run)
  const localRuns = localReader.briefs + localReader.searches
  const visits = read(data.run, snapshot)
  const stats = effortSummary(data, visits, now)
  const download = () => {
    const payload = {
      format: 'tarnfield.observation.v2',
      asOf: now,
      scope:
        'New intake only for service goals. This tab only for active time. Preloaded examples appear separately. Fictional events, Eastern dates and milliseconds.',
      idleCutoffSeconds: 30,
      localReader,
      ...stats,
      visits,
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    )
    link.download = 'tarnfield-handling-time.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <>
      <OutcomeReport stats={stats} download={download} />
      <section className="card effort">
        <div className="card-title">
          <h2>
            <Clock3 />
            Handling time
          </h2>
          <span className="effort-scope">Includes practice on the starting examples</span>
        </div>
        <p>Active review in this tab · Simulated workflow events from this workspace</p>
        <dl className="effort-kpis">
          <div>
            <dt>Assistant time</dt>
            <dd>{duration(stats.assistantMs)}</dd>
          </div>
          <div>
            <dt>Underwriting time</dt>
            <dd>{duration(stats.writerMs)}</dd>
          </div>
          <div>
            <dt>Requests</dt>
            <dd>{stats.requests}</dd>
          </div>
          <div>
            <dt>Handoffs</dt>
            <dd>{stats.handoffs}</dd>
          </div>
          <div>
            <dt>Withdrawn</dt>
            <dd>{stats.withdrawals}</dd>
          </div>
          <div>
            <dt>Local AI runs</dt>
            <dd data-testid="local-runs">{localRuns}</dd>
          </div>
        </dl>
        <p className="reader-meter" data-testid="reader-meter">
          <b>MiniLM in this tab</b> · {localReader.briefs} {localReader.briefs === 1 ? 'brief' : 'briefs'} ·{' '}
          {localReader.searches} {localReader.searches === 1 ? 'search' : 'searches'} ·{' '}
          {localReader.comparisons} comparisons · {localReader.failures} failed runs
          <span>External reader attempts · {stats.modelAttempts}</span>
        </p>
        {stats.rows.length ? (
          <div className="effort-table scroll">
            <table>
              <thead>
                <tr>
                  <th>Submission</th>
                  <th>Assistant</th>
                  <th>Underwriting</th>
                  <th>First contact</th>
                  <th>Decision reply</th>
                  <th>Broker wait</th>
                  <th>Sources opened</th>
                  <th>Clicks</th>
                </tr>
              </thead>
              <tbody>
                {stats.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <button className="link" onClick={() => choose(row.id)}>
                        {row.name}
                        <ArrowRight />
                      </button>
                      <small>
                        {row.id}
                        {!row.startedHere ? ' · Sample' : ''}
                      </small>
                    </td>
                    <td>{duration(row.assistantMs || null)}</td>
                    <td>{duration(row.writerMs || null)}</td>
                    <td>{duration(row.elapsedToContact)}</td>
                    <td>{duration(row.elapsedToResponse)}</td>
                    <td>{duration(row.brokerMs)}</td>
                    <td>{row.sources}</td>
                    <td>{row.clicks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <Activity />
            Open a case assigned to your role to start measuring.
          </div>
        )}
        <details>
          <summary>How to read these numbers</summary>
          <p>
            Review time is an estimate. The clock runs while the assigned reviewer is on an open file, pauses
            after 30 seconds without interaction, and stops when the tab loses focus. It excludes loading,
            demo controls and simulating broker replies. Counts are stored only in this browser tab. No
            message text or keys are recorded by the timer.
          </p>
          <p>
            From original receipt, first contact includes a request for information. Decision reply ends only
            at an approved broker answer. Neither an internal decision nor a referral qualifies. Broker wait
            adds completed request-to-reply intervals, counting a reminder within an existing wait only once.
            Blank times are unavailable. All staged actions are excluded from elapsed intervals.
          </p>
          <p>
            Dana’s 45 minutes per file and three working days to first response measure different things.
            Practice runs cannot establish time saved in production.
          </p>
        </details>
      </section>
    </>
  )
}
