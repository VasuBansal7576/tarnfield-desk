'use client'
import { runtime } from './runtime'
import { Cited } from './Cited'
import { actions } from '../domain/transfers'
import { EffortReport } from './Effort'
import { useState } from 'react'
import {
  ScanSearch,
  Download,
  FileArchive,
  FileJson,
  History,
  LoaderCircle,
  Search,
  ShieldCheck,
  Workflow,
} from 'lucide-react'
import { PEOPLE, activeFiles, usd, type EventRecord } from '../domain/model'
import {
  Avatar,
  Chip,
  Hint,
  Modal,
  SourceLink,
  Badge,
  fileURL,
  mainField,
  timestamp,
  useWorkspace,
} from './shared'

function LogEvent({ event: e, global = false }: { event: EventRecord; global?: boolean }) {
  const { data, choose, s, inspect } = useWorkspace()
  const item = global ? data.items.find((i) => i.id === e.caseId)! : s
  const files = item.files.filter((f) => e.sources.includes(f.id))
  const messages = item.messages.filter((m) => e.sources.includes(m.hash))
  const byReviewer =
    (e.transfer?.kind === 'refer' || e.transfer?.kind === 'decision') &&
    item.decisions.find((d) => d.time === e.time && d.by === e.by)
  const seeded = e.staged === true
  return (
    <div className="event">
      <div className="event-icon">{e.by === 'intake' ? <Workflow /> : <Avatar role={e.by} />}</div>
      <div className="event-body">
        <div className="row between wrap">
          <h3>{e.title}</h3>
          <time>{timestamp(e.time)}</time>
        </div>
        <div className="event-who">
          {e.actor}
          {e.by !== 'intake' ? ' · ' + PEOPLE[e.by].title : ''} · Revision {e.revision}
          {seeded ? ' · Example event' : ''}
        </div>
        {global && (
          <button className="link" onClick={() => choose(e.caseId, 'history')}>
            {item.analysis.insured} · {e.caseId}
            <ScanSearch />
          </button>
        )}
        {e.transfer && (
          <div className={'delivery-line ' + e.transfer.kind}>
            <ShieldCheck />
            {actions[e.transfer.kind]} · {e.transfer.reference}
            {e.transfer.replaces ? ' · replaces ' + e.transfer.replaces : ''}
          </div>
        )}
        <p className="pre-line">{e.memo}</p>
        {!global && byReviewer && <Cited rows={byReviewer.cited} />}
        {!!e.changes.length && (
          <ul>
            {e.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        )}
        <details>
          <summary>Evidence and recommendation</summary>
          <div className="event-detail">
            <b>{e.guide}</b>
            {e.work && (
              <p>
                Assigned to {PEOPLE[e.work.owner].name} ·{' '}
                {{ guide: 'Within guide', exception: 'Guide exception', manual: 'Manual check' }[e.work.kind]}
              </p>
            )}
            {item.firstComplete?.revision === e.revision && (
              <p>
                First complete evidence · Mail {item.firstComplete.turn} received{' '}
                {timestamp(item.firstComplete.time)}
              </p>
            )}
            <p>{e.recommendation}</p>
            {global ? (
              <button className="link" onClick={() => choose(e.caseId, 'history')}>
                Inspect this case
              </button>
            ) : (
              <div className="source-row">
                {messages.map((m) => (
                  <button
                    className="link"
                    key={m.hash}
                    onClick={() => inspect({ file: 'mail-' + m.number, field: '' })}
                  >
                    Email {m.number}
                    <ScanSearch />
                  </button>
                ))}
                {files.map((f) => (
                  <SourceLink
                    key={f.id}
                    label={f.name + ' · M' + f.mail}
                    refTo={{ file: f.id, field: mainField(f) }}
                  />
                ))}
              </div>
            )}
            <div className="hash">
              {e.transfer && (
                <>
                  <span>Transfer</span>
                  <code>{e.transfer.sha256}</code>
                </>
              )}
              <span>Previous</span>
              <code>{e.previous}</code>
              <span>Event</span>
              <code>{e.digest}</code>
            </div>
          </div>
        </details>
      </div>
    </div>
  )
}
function Verify() {
  const { s } = useWorkspace()
  const [result, setResult] = useState<'idle' | 'waiting' | 'verified' | 'failed'>('idle')
  const [text, setText] = useState('')
  async function check() {
    setResult('waiting')
    try {
      const r = await runtime.request(fileURL(s, { audit: 'status' }))
      const status = (await r.json()) as { verified: number; emails: number; transfers: number }
      if (!r.ok || status.verified !== s.rev) throw Error()
      setResult('verified')
      setText(
        status.verified +
          ' revisions · ' +
          status.emails +
          ' original email' +
          (status.emails === 1 ? '' : 's') +
          ' · ' +
          status.transfers +
          ' transfer' +
          (status.transfers === 1 ? '' : 's'),
      )
    } catch {
      setResult('failed')
    }
  }
  return (
    <div className="row wrap verify">
      {result === 'verified' ? (
        <>
          <Chip tone="green">
            <ShieldCheck />
            Verified
          </Chip>
          {text}
        </>
      ) : (
        <>
          <button className="btn" disabled={result === 'waiting'} onClick={check}>
            {result === 'waiting' ? <LoaderCircle className="spin" /> : <ShieldCheck />}Verify trail
          </button>
          {result === 'failed' && (
            <span className="warm">Couldn’t verify this revision. Refresh before continuing.</span>
          )}
        </>
      )}
    </div>
  )
}
export function HistoryTab() {
  const { data, s } = useWorkspace()
  const events = data.events.filter((e) => e.caseId === s.id)
  return (
    <div className="stack">
      <div className="card audit-top">
        <div>
          <h2>
            <History />
            Decision history
          </h2>
          <p>Each revision preserves the sources, guide, recommendation and actor at that point in time.</p>
        </div>
        <div className="row wrap">
          <Verify key={s.id + s.rev} />
          <a href={fileURL(s, { audit: 'zip' })} className="btn" download>
            <FileArchive />
            Audit pack
          </a>
          <a className="link" href={fileURL(s, { audit: 'json' })} download>
            <FileJson />
            JSON
          </a>
        </div>
      </div>
      <div className="card timeline">
        {events.map((e) => (
          <LogEvent key={e.digest} event={e} />
        ))}
      </div>
      <Hint>
        Verification recomputes the linked hashes and checks the original emails. The demo uses switchable
        roles and simulated records. A production audit would also need authenticated identities and
        independent retention.
      </Hint>
    </div>
  )
}
export function Activity() {
  const { data } = useWorkspace()
  const [who, setWho] = useState('all'),
    [query, setQuery] = useState('')
  const events = data.events.filter(
    (e) =>
      (who === 'all' || e.by === who) &&
      [data.items.find((i) => i.id === e.caseId)?.analysis.insured, e.caseId, e.title, e.actor]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  return (
    <div className="stack">
      <div className="section-title">
        <h1>Activity</h1>
        <p>Review actions across your demo workspace. All times are Eastern.</p>
      </div>
      <EffortReport />
      <div className="log-filter">
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search history"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search applicant, reviewer or action…"
          />
        </label>
        <select
          className="input"
          aria-label="Filter actors"
          value={who}
          onChange={(e) => setWho(e.target.value)}
        >
          <option value="all">All actors</option>
          <option value="intake">Intake agent</option>
          {Object.entries(PEOPLE).map(([k, v]) => (
            <option value={k} key={k}>
              {v.name}
            </option>
          ))}
        </select>
      </div>
      <div className="card timeline">
        {events.map((e) => (
          <LogEvent key={e.digest} event={e} global />
        ))}
        {!events.length && <div className="empty">No matching activity.</div>}
      </div>
    </div>
  )
}

export function Receipt() {
  const { s, open, page, go } = useWorkspace()
  const d = s.decisions.at(-1)!
  return (
    <Modal title="Policy system record" subtitle={d.receipt + ' · Simulated handoff'} wide="large">
      <div className="modal-body scroll stack">
        <div className="row between wrap">
          <h2>{s.analysis.insured}</h2>
          <Badge s={s} />
        </div>
        <dl className="info-lines">
          <div>
            <dt>Reference</dt>
            <dd>
              {s.id} · {d.receipt}
            </dd>
          </div>
          <div>
            <dt>Insured value</dt>
            <dd>{usd(d.amount)}</dd>
          </div>
          <div>
            <dt>Decision maker</dt>
            <dd>
              {PEOPLE[d.by].name} · {PEOPLE[d.by].title}
            </dd>
          </div>
          <div>
            <dt>Recorded</dt>
            <dd>{timestamp(d.time)}</dd>
          </div>
          <div>
            <dt>Guide</dt>
            <dd>{s.analysis.guide}</dd>
          </div>
          <div>
            <dt>Recommendation</dt>
            <dd>{d.guidance}</dd>
          </div>
          <div>
            <dt>Reason</dt>
            <dd>{d.reason}</dd>
          </div>
          {d.exceptionApproval && (
            <div>
              <dt>Exception approval</dt>
              <dd>{d.exceptionApproval}</dd>
            </div>
          )}
        </dl>
        <Cited rows={d.cited} />
        <h3>Sources used</h3>
        <div className="source-row">
          {activeFiles(s).map((f) => (
            <SourceLink key={f.id} label={f.name} refTo={{ file: f.id, field: mainField(f) }} />
          ))}
        </div>
        <a className="link" download href={fileURL(s, { policy: 'json' })}>
          <Download />
          Download policy system payload
        </a>
        <Hint>This is a recorded underwriting decision. No price or coverage was issued.</Hint>
      </div>
      <div className="modal-foot">
        <button
          className="btn"
          onClick={() => {
            open(null)
            go('records')
          }}
        >
          Open policy system
        </button>
        <a className="btn" download href={fileURL(s, { audit: 'zip' })}>
          <Download />
          Audit pack
        </a>
        <button
          className="btn primary"
          onClick={() => {
            open(null)
            page('history')
          }}
        >
          <History />
          Review audit trail
        </button>
      </div>
    </Modal>
  )
}
