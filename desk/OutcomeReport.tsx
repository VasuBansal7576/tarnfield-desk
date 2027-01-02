'use client'
import { useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  CircleHelp,
  Download,
  Plus,
  Timer,
  Target,
  ArrowUpRight,
} from 'lucide-react'
import { type effortSummary, duration } from '../domain/effort'
import { type ClockRow, type Allocation } from '../domain/service'
import { PEOPLE, type Role, usd } from '../domain/model'
import { timestamp, fmtDate, fmtTime, useWorkspace } from './shared'
import exampleData from '../server/generated/service-example.json'

type Stats = ReturnType<typeof effortSummary>
type Worked = Awaited<ReturnType<typeof import('../tools/service-example').buildServiceExample>>
type Row = Stats['rows'][number] & Partial<Worked['rows'][number]>
const example = exampleData as unknown as Worked
const names = {
  guide: 'Within guide',
  exception: 'Guide exception',
  manual: 'Manual check',
  unknown: 'Unclassified',
}
const groups = { arrival: 'At intake', later: 'Cleared later', unresolved: 'Checks open', unknown: 'Unknown' }
const answers = {
  sameDay: 'Same day',
  due: 'Due today',
  late: 'Answered late',
  overdue: 'Overdue',
  unavailable: 'No clock',
}
const pct = (x: number | null) =>
  x === null ? '—' : (x * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%'
const short = (t: number | null) => (t === null ? '—' : fmtDate(t, false) + ' · ' + fmtTime(t))
const time = (ms: number) => (ms > 0 && ms % 60000 === 0 ? ms / 60000 + 'm' : duration(ms))
const typeName = (v: ClockRow['currentFit']) =>
  v === 'guide' ? 'Fits guide' : v === 'exception' ? 'Exception' : 'Open checks'

function Distribution({ amounts, unit = false }: { amounts: [string, number, string][]; unit?: boolean }) {
  const total = amounts.reduce((n, [, x]) => n + x, 0)
  return (
    <div className="distribution">
      <div className="outcome-track" aria-hidden="true">
        {amounts.map(
          ([name, x, c]) =>
            x > 0 && <i key={name} className={c} style={{ width: (x / total) * 100 + '%' }} />,
        )}
      </div>
      <ul>
        {amounts.map(([name, x, c]) => (
          <li key={name}>
            <i className={c} />
            {name} <b>{total ? (unit ? time(x) : x) : '—'}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Breakdown({ goals }: { goals: Stats['goals'] }) {
  const { arrival: a, later: b, all, time: work, share } = goals
  const hours: [string, number, string][] = [
    [names.guide, work.guide, 'aligned'],
    [names.exception, work.exception, 'exceptions'],
    [names.manual, work.manual, 'manual'],
  ]
  if (work.unknown) hours.push([names.unknown, work.unknown, 'unknown'])
  const results: [string, number, string][] = [
    ['Same day', a.sameDay, 'aligned'],
    ['Due today', a.due, 'outstanding'],
    ['Late reply', a.late, 'exceptions'],
    ['Overdue', a.overdue, 'missed'],
  ]
  if (a.unavailable) results.push(['Unclassified', a.unavailable, 'unknown'])
  return (
    <div className="goal-charts">
      <div>
        <h3>
          <Timer />
          Same-day answers
        </h3>
        <div className="headline-value" data-testid="reply-rate">
          <b>{pct(a.rate)}</b>
          <span>
            {a.total ? a.sameDay + ' of ' + a.total + ' complete at intake' : 'No complete arrivals yet'}
          </span>
        </div>
        <Distribution amounts={results} />
        <p>
          The broker must hear whether we’ll prepare a quote. Internal decisions and requests for missing
          information leave the clock running.
        </p>
      </div>
      <div>
        <h3>
          <Target />
          Underwriter time within guide
        </h3>
        <div className="headline-value" data-testid="fit-share">
          <b>{pct(share)}</b>
          <span>
            {all ? time(work.guide) + ' of ' + time(all) + ' active review' : 'No underwriting time yet'}
          </span>
        </div>
        <Distribution amounts={hours} unit />
        <p>
          Guide fit is our estimate of business worth pursuing. A senior referral for the amount alone still
          counts.
        </p>
      </div>
      <div className="goal-context">
        <span>
          <b>{b.total ? b.sameDay + ' / ' + b.total : '—'}</b> same day after later clearance
        </span>
        <span>
          <b>{goals.unresolved}</b> still incomplete
        </span>
        <span>
          <b>{goals.requested}</b> files with requests
        </span>
        {a.paused > 0 && (
          <span>
            <b>{a.paused}</b> paused after intake
          </span>
        )}
        {goals.unknown > 0 && (
          <span>
            <b>{goals.unknown}</b> without prior data
          </span>
        )}
      </div>
    </div>
  )
}
function rationale(c: ClockRow) {
  if (c.cohort === 'unknown') return 'The original arrival checks are unavailable for this version.'
  if (c.cohort === 'unresolved')
    return 'No complete packet yet. An information request is tracked as contact only.'
  const a =
    c.cohort === 'arrival'
      ? 'Complete on arrival. The original clock survives any later correction.'
      : 'Cleared after intake. Its separate clock starts at receipt of the evidence, even if review happens later.'
  if (c.paused) return a + ' The broker pause prevents contact. The clock stays visible.'
  if (!c.currentFit) return a + ' Evidence changed. Resolve the open checks before proceeding.'
  if (c.answer !== null)
    return (
      a +
      ' The approved answer reached the simulated outbox ' +
      (c.result === 'sameDay' ? 'the same day.' : 'on a later date.')
    )
  return a + ' An internal action cannot stop this clock.'
}
function description(split: Allocation) {
  return (
    (Object.keys(names) as (keyof Allocation)[])
      .filter((k) => split[k] > 0)
      .map((k) => names[k] + ' ' + time(split[k]))
      .join(' · ') || 'No active underwriting time recorded'
  )
}

function OutcomeItem({ row, expanded, toggle }: { row: Row; expanded: boolean; toggle: () => void }) {
  const { choose, data } = useWorkspace()
  const c = row.clock
  const item = row.timeline ? null : data.items.find((s) => s.id === row.id)
  const owner = row.owner ?? item?.owner
  const amount = row.amount === undefined ? item?.analysis.amount : row.amount
  return (
    <div className="outcome-item">
      <button
        type="button"
        data-outcome={row.id}
        aria-expanded={expanded}
        aria-controls={'detail-' + row.id}
        className="outcome-row"
        onClick={toggle}
      >
        <span>
          <strong>{row.name}</strong>
          <small>
            {row.id} · {typeName(c.currentFit)}
          </small>
        </span>
        <span>
          {groups[c.cohort]}
          <small>{short(c.start)}</small>
        </span>
        <span>
          {c.result === 'unavailable' && c.request !== null ? 'Request only' : answers[c.result]}
          <small>
            {c.answer !== null
              ? short(c.answer)
              : c.paused
                ? 'Contact paused'
                : owner
                  ? 'With ' + PEOPLE[owner].name.split(' ')[0]
                  : '—'}
          </small>
        </span>
        <span>
          {row.writerMs ? time(row.writerMs) : '—'}
          <small>
            {row.allocation.guide
              ? time(row.allocation.guide) + ' in guide'
              : row.writerMs
                ? 'Other review'
                : 'No review'}
          </small>
        </span>
        <ChevronDown />
      </button>
      <div hidden={!expanded} id={'detail-' + row.id} className="outcome-detail">
        <p>{rationale(c)}</p>
        <dl>
          {(
            [
              ['Intake', short(c.received)],
              ['First request', short(c.request)],
              ['Complete evidence', c.mail ? 'M' + c.mail + ' · R' + c.readyRev : '—'],
              ['Current property', usd(amount)],
            ] as const
          ).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>{description(row.allocation)}</p>
        {row.timeline ? (
          <ol className="example-path">
            {row.timeline.map((e) => (
              <li key={e.id}>
                <time>{short(e.time)}</time>
                <div>
                  <strong>{e.label}</strong>{' '}
                  <small>
                    {e.role === 'intake' ? 'Intake agent' : PEOPLE[e.role as Role].name}
                    {e.receipt && ' · ' + e.receipt}
                  </small>
                </div>
                <span>
                  {e.work && e.minutes > 0
                    ? PEOPLE[e.work.owner].name.split(' ')[0] +
                      ' · ' +
                      time(e.minutes * 60000) +
                      ' · ' +
                      names[e.work.kind]
                    : null}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="outcome-links">
            <button className="link" onClick={() => choose(row.id)}>
              Open submission <ArrowRight />
            </button>
            <button className="link" onClick={() => choose(row.id, 'history')}>
              Audit trail <ArrowUpRight />
            </button>
            {!!(c.answer || c.request) && (
              <button className="link" onClick={() => choose(row.id, 'mail')}>
                Read messages <ArrowUpRight />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function OutcomeReport({ stats, download }: { stats: Stats; download: () => void }) {
  const { data, run, open, busy } = useWorkspace()
  const [worked, select] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(location.search).get('view') === 'example',
  )
  const [expanded, set] = useState('')
  function show(demo: boolean) {
    select(demo)
    set('')
    const url = new URL(location.href)
    url.searchParams.set('view', demo ? 'example' : 'activity')
    window.history.replaceState(window.history.state, '', url.toString())
  }
  const live = stats.rows.filter((x) => x.startedHere)
  const rows: Row[] = worked ? example.rows : live
  const goals = worked ? example.goals : stats.goals
  return (
    <section className="card outcomes" data-testid="service">
      <div className="outcome-head">
        <h2>Broker service &amp; underwriting</h2>
        <div className="outcome-tabs" aria-label="Measurement source">
          <button aria-pressed={!worked} onClick={() => show(false)}>
            Your intake · {live.length}
          </button>
          <button data-testid="service-example" aria-pressed={worked} onClick={() => show(true)}>
            Worked example
          </button>
        </div>
      </div>
      <p className={worked ? 'scripted' : 'real-scope'}>
        {worked
          ? 'Scripted example · 8 synthetic cases as of ' +
            timestamp(example.asOf) +
            '. All times are illustrative.'
          : 'Only new submissions in this workspace. Underwriter time covers this tab only. The starting examples are excluded.'}
      </p>
      <Breakdown goals={goals} />
      {rows.length ? (
        <>
          <div className="outcome-caption">
            <strong>Trace each result</strong>
            {!worked && (
              <button className="link" onClick={download}>
                <Download />
                Export measurements
              </button>
            )}
          </div>
          <div className="outcome-row outcome-labels" aria-hidden="true">
            <span>Submission</span>
            <span>Complete packet</span>
            <span>Broker answer</span>
            <span>Underwriter time</span>
          </div>
          <div className="goal-rows scroll">
            {rows.map((r) => (
              <OutcomeItem
                key={r.id}
                row={r}
                expanded={r.id === expanded}
                toggle={() => set(expanded === r.id ? '' : r.id)}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="start-measure">
          <div>
            <strong>Time a complete submission</strong>
            <p>
              Try Cedar &amp; Finch Markets. Verify the $8.4M packet, switch to James and review his decision
              reply.
            </p>
          </div>
          {data.role === 'assistant' ? (
            <button
              className="btn primary compact"
              disabled={busy || data.items.length >= 40}
              onClick={() =>
                run({ op: 'new', input: { sample: 'N01' } }, 'Opened a new case for measurement.')
              }
            >
              <Plus />
              Start Cedar &amp; Finch
            </button>
          ) : (
            <button className="btn" onClick={() => open('role')}>
              Switch role
            </button>
          )}
        </div>
      )}
      <details className="goal-method">
        <summary>
          <CircleHelp />
          What counts toward each goal?
        </summary>
        <p>
          The target is a same-day answer for complete submissions. We use the Eastern calendar date,
          including weekends, with no assumed cut-off. Intake means receipt by this desk. Mailbox sync delays
          would need to be included in production.
        </p>
        <p>
          The first check must show matched supported documents, no open issues or pause and an authority
          route. Exceptions still qualify for service. Files cleared later use the incoming evidence time in a
          separate group. Withdrawals and pauses after a complete arrival never erase a miss. A partial day
          can still contain open files.
        </p>
        <p>
          We count a quote-intent or decline only when the decision maker separately approves the simulated
          outbox message. Requests, acknowledgments, policy writes and referrals do not qualify. There is no
          live delivery.
        </p>
        <p>
          Open cases stay in the total. Underwriter, senior and chief time is grouped by the exact revision
          they saw. Exceptions and manual checks still need attention. Before a pilot, have the underwriting
          team label business they want independently and check the desk’s classification against those
          labels.
        </p>
        {!worked && !rows.length && (
          <button className="link" onClick={download}>
            <Download />
            Export measurements
          </button>
        )}
      </details>
    </section>
  )
}
