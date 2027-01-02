'use client'
import { runtime } from './runtime'
import { Cited } from './Cited'
import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Building2,
  CheckCheck,
  Download,
  History,
  LoaderCircle,
  MailCheck,
  Search,
  ShieldCheck,
  Undo2,
  CircleAlert,
  ScanSearch,
} from 'lucide-react'
import { actions, type Delivery } from '../domain/transfers'
import { PEOPLE, usd, type Submission, type Source } from '../domain/model'
import { pendingNotice } from '../domain/delivery'
import { Chip, fileURL, lineNames, timestamp, useWorkspace } from './shared'

type Queue = 'policy' | 'outbox'
const title = (s: Submission, q: Queue) => {
  if (q === 'outbox')
    return pendingNotice(s)
      ? 'Response due'
      : s.notification
        ? 'Decision sent'
        : s.sent.at(-1)?.reminder
          ? 'Reminder'
          : 'Request'
  if (!s.verification) return 'Withdrawn'
  if (s.stage === 'referred') return 'Referred'
  if (s.stage === 'quoted') return 'Quote approved'
  if (s.stage === 'declined') return 'Declined'
  return 'Verified draft'
}
function Contents({ row, s }: { row: Delivery; s: Submission }) {
  const { choose, inspect } = useWorkspace()
  const { fields: f, reference, replaces } = row.payload
  if ('body' in f)
    return (
      <article className="dispatch">
        <h3>{f.subject}</h3>
        <small>
          {f.approvedBy} to {f.to} · {timestamp(f.sentAt)}
        </small>
        <p>{f.body}</p>
        <small>
          {f.id}
          {f.decisionReceipt ? ' · ' + f.decisionReceipt : ''}
        </small>
      </article>
    )
  if ('usable' in f)
    return (
      <aside className="pas-recalled">
        <Undo2 />
        <div>
          <h2>Entry withdrawn</h2>
          <p>
            {replaces || 'The previous version'} is no longer usable.{' '}
            {s.returned
              ? 'Underwriting returned the file.'
              : s.messages.at(-1)?.withdrewHandoff
                ? 'A broker reply changed the evidence.'
                : 'The case needs a fresh review.'}{' '}
            The earlier figures remain in the audit history.
          </p>
          <button className="link" onClick={() => choose(s.id)}>
            Review the open checks <ArrowRight />
          </button>
        </div>
      </aside>
    )
  function source(r: Source) {
    choose(s.id)
    inspect(r)
  }
  const link = (label: string, r: Source) => (
    <button className="link" onClick={() => source(r)}>
      {label}
      <ScanSearch />
    </button>
  )
  return (
    <div className="pas-fields">
      <div className="pas-highlight">
        <span>
          Total insured value<strong>{usd(f.totalInsuredValue)}</strong>
        </span>
        <div>
          {link('PDF · page ' + f.sources.application.page, {
            file: f.sources.application.sha256,
            field: 'value',
          })}
          {link(
            'page' in f.sources.schedule
              ? 'Scanned schedule · page ' + f.sources.schedule.page
              : f.sources.schedule.worksheet + ' · ' + f.sources.schedule.formulaOrRange,
            {
              file: f.sources.schedule.sha256,
              field: f.sources.schedule.formulaOrRange,
            },
          )}
        </div>
      </div>
      <dl className="pas-grid">
        <div>
          <dt>Effective term</dt>
          <dd>{f.proposedTerm}</dd>
        </div>
        <div>
          <dt>Lines of business</dt>
          <dd>{lineNames(f.lines)}</dd>
        </div>
        <div>
          <dt>Industry</dt>
          <dd>{f.industry}</dd>
        </div>
        {f.liabilityLimit && (
          <div>
            <dt>GL · occurrence / aggregate</dt>
            <dd>
              {usd(f.liabilityLimit)} / {usd(f.liabilityAggregate)}
            </dd>
          </div>
        )}
        <div>
          <dt>Verified by</dt>
          <dd>{f.reviewedBy}</dd>
        </div>
        <div>
          <dt>{'decision' in f ? 'Decided by' : 'Assigned to'}</dt>
          <dd>{'decision' in f ? f.decision.by : f.assignedTo}</dd>
        </div>
      </dl>
      <h3>Scheduled locations</h3>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Address</th>
              <th>Construction</th>
              <th>Property</th>
            </tr>
          </thead>
          <tbody>
            {f.locations.map((t, i) => (
              <tr key={i}>
                <td>
                  {t.address}, {t.state}
                </td>
                <td>{t.construction}</td>
                <td>{link(usd(t.propertyUSD), { file: f.sources.schedule.sha256, field: t.sourceCell })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Loss history</h3>
      {f.lossRuns.map((r, i) => (
        <p key={i}>
          {link(r.lines.join(' + ') + ' · ' + r.issued, { file: r.sha256, field: 'issued' })} ·{' '}
          {r.claims ?? 'Unknown'} claim{r.claims === 1 ? '' : 's'}{' '}
          {r.claims ? ' · ' + r.status + ' · ' + usd(r.incurredUSD) + ' incurred' : ''}
        </p>
      ))}
      {f.exceptions.length > 0 && (
        <>
          <h3>Guide exceptions</h3>
          {f.exceptions.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </>
      )}
      {f.referralHistory.map((r, i) => (
        <div key={i}>
          <h3>Referral from {PEOPLE[r.from].name}</h3>
          <p>{r.reason}</p>
          <Cited link={link} rows={r.cited} />
        </div>
      ))}
      {'decision' in f && (
        <div>
          <h3>Decision · {f.decision.outcome === 'quote' ? 'Approve quote' : 'Decline'}</h3>
          <p>{f.decision.reason}</p>
          <Cited link={link} rows={f.decision.cited} />
          {f.decision.exceptionApproval && <p>Exception approval · {f.decision.exceptionApproval}</p>}
        </div>
      )}
      <small>
        {reference} · {f.guide} · Revision {f.revision}
      </small>
    </div>
  )
}
function Receiver({ s, queue }: { s: Submission; queue: Queue }) {
  const { data, choose, reload } = useWorkspace()
  const [rows, received] = useState<Delivery[] | null>()
  const head = data.events.find((x) => x.caseId === s.id && x.revision === s.rev)?.digest
  const id = s.id,
    rev = s.rev
  const src = fileURL(s, { rev, transfers: 'view' })
  useEffect(() => {
    const ctrl = new AbortController()
    void runtime.request(src, { cache: 'no-store', signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw Error()
        const result = (await res.json()) as { revision: number; digest: string; transfers: Delivery[] }
        if (result.revision !== rev || result.digest !== head) throw Error()
        if (!ctrl.signal.aborted) received(result.transfers)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) received(null)
      })
    return () => ctrl.abort()
  }, [src, head, rev])
  const policy = rows?.filter((r) => r.payload.destination === 'policy') ?? []
  const sent = rows?.filter((r) => r.payload.destination === 'outbox') ?? []
  const show = queue === 'policy' ? policy.slice(-1) : sent.slice().reverse()
  const due = pendingNotice(s)
  return (
    <section className="card receiver">
      <header>
        <div>
          <small>
            {id} · {title(s, queue)}
          </small>
          <h2>{s.analysis.insured}</h2>
        </div>
        <button className="btn" onClick={() => choose(s.id)}>
          Open case <ArrowRight />
        </button>
      </header>
      {rows === undefined ? (
        <div className="empty" role="status">
          <LoaderCircle className="spin" /> Checking transfer receipts…
        </div>
      ) : rows === null ? (
        <div className="empty" role="alert">
          <CircleAlert /> This record changed or could not be verified.{' '}
          <button className="link" onClick={reload}>
            Refresh
          </button>
        </div>
      ) : (
        <>
          {due && (
            <aside className="notice-due">
              <MailCheck /> {PEOPLE[s.owner].name} still needs to approve the response.
            </aside>
          )}
          {show.map((row) => (
            <Contents key={row.source} row={row} s={s} />
          ))}
          {!show.length && <p>No approved messages have left the desk.</p>}
          {(queue === 'policy' ? policy : sent).length > 0 && (
            <div className="transfer-history">
              <h3>
                <CheckCheck /> Verified receipts
              </h3>
              {(queue === 'policy' ? policy : sent).map(({ payload: t, source }) => (
                <div key={source}>
                  <span>
                    {actions[t.kind]}
                    {data.events.find((e) => e.digest === source)?.staged ? ' · Example' : ''}
                  </span>
                  <small>
                    R{t.revision} · {t.reference}
                  </small>
                </div>
              ))}
            </div>
          )}
          <footer className="row wrap">
            <button className="link" onClick={() => choose(id, 'history')}>
              <History /> Decision history
            </button>
            <a href={fileURL(s, { transfers: 'json', rev })} download className="link">
              <Download /> All receipts
            </a>
            <a className="link" download href={fileURL(s, { audit: 'zip', rev })}>
              <ShieldCheck /> Audit pack
            </a>
          </footer>
        </>
      )}
    </section>
  )
}
export function PolicySystem() {
  const { data, s } = useWorkspace()
  const [filter, setFilter] = useState('')
  const [id, select] = useState(s.id)
  const [queue, tab] = useState<Queue>('policy')
  const entries = (q: Queue) =>
    data.items.filter(
      (t) =>
        (q === 'outbox' && pendingNotice(t)) ||
        data.events.some((e) => e.caseId === t.id && e.transfer?.destination === q),
    )
  const cases = entries(queue).filter((t) =>
    [t.analysis.insured, t.id, title(t, queue), t.messages[0].sender, t.decisions.at(-1)?.receipt]
      .join(' ')
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  )
  const active = cases.find((x) => x.id === id) ?? cases[0]
  return (
    <div className="stack pas">
      <div className="section-title">
        <div className="row wrap">
          <h1>Policy records</h1>
          <Chip tone="purple" dot={false}>
            Simulated systems
          </Chip>
        </div>
        <p>
          Check what the policy system received and what a person approved for the broker. No coverage is
          issued or email delivered.
        </p>
      </div>
      <div className="pas-navigation">
        <div className="quick-filters">
          <button
            aria-pressed={queue === 'policy'}
            onClick={() => {
              tab('policy')
              setFilter('')
            }}
          >
            <Building2 />
            Policy entries <span>{entries('policy').length}</span>
          </button>
          <button
            aria-pressed={queue === 'outbox'}
            onClick={() => {
              tab('outbox')
              setFilter('')
            }}
          >
            <MailCheck />
            Broker outbox <span>{entries('outbox').length}</span>
          </button>
        </div>
        <label className="search">
          <Search />
          <input
            aria-label="Find policy entry"
            type="search"
            placeholder="Search insured, status or ID"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      </div>
      {!active ? (
        <div className="card empty">No matching records.</div>
      ) : (
        <div className="pas-columns">
          <div className="card pas-list">
            {cases.map((t) => (
              <button key={t.id} aria-pressed={t === active} onClick={() => select(t.id)}>
                <strong>{t.analysis.insured}</strong>
                <span>
                  {t.id} <span>{title(t, queue)}</span>
                </span>
              </button>
            ))}
          </div>
          <Receiver
            key={active.id + '-' + active.rev + '-' + queue + '-' + data.run}
            s={active}
            queue={queue}
          />
        </div>
      )}
    </div>
  )
}
