'use client'
import { Cited } from './Cited'
import { ArrowRight, FileCheck2, FileClock, ShieldCheck, BookOpen } from 'lucide-react'
import { ValueProof } from './Proof'
import { GUIDE, PEOPLE, usd, type DocumentFile } from '../domain/model'
import { briefFor, compareFiles, type Citation, type FactRow } from '../domain/brief'
import { pinned } from '../agent/note'
import { SourceLink, useWorkspace, fmtDate } from './shared'

function Cite({ value }: { value: Citation }) {
  return (
    <SourceLink refTo={value.source} style="brief-link">
      {value.text}
    </SourceLink>
  )
}
function Row({ row, delta = false }: { row: FactRow; delta?: boolean }) {
  return (
    <div className={'brief-row' + (row.attention ? ' attention' : '')}>
      <span>{row.label}</span>
      <div>
        {row.values.map((item, i) => (
          <span className="brief-chip" key={i}>
            {i > 0 && delta && <ArrowRight />}
            <Cite value={item} />
          </span>
        ))}
      </div>
    </div>
  )
}
export function VersionChanges({ old, next }: { old: DocumentFile; next: DocumentFile }) {
  const rows = compareFiles(old, next)
  if (!rows.length)
    return (
      <p className="version-note">No difference found in the fields compared. Check both original files.</p>
    )
  return (
    <div className="version-delta">
      <h3>Changes found</h3>
      {rows.map((row, i) => (
        <Row key={i} row={row} delta />
      ))}
    </div>
  )
}
export function DecisionBrief({ compact = false }: { compact?: boolean }) {
  const { s, open } = useWorkspace()
  const v = s.verification
  const brief = v?.brief ?? (v && briefFor(s, v.evidence))
  if (!v || !brief) return null
  const referred = s.stage === 'referred'
  const role = PEOPLE[s.owner]
  const limit = s.owner === 'underwriter' ? GUIDE.underwriter : s.owner === 'senior' ? GUIDE.senior : Infinity
  const higher = v.value > limit
  const exception = brief.exceptions.length > 0
  const prior = s.decisions.at(-1)
  const action =
    referred && prior ? 'Referred by ' + PEOPLE[prior.by].name + ' · ' + prior.reason : brief.recommendation
  const facts = (
    <>
      <div className="brief-group">
        <h3>Locations & insured values</h3>
        {brief.sites.map((row, i) => (
          <Row key={i} row={row} />
        ))}
      </div>
      <div className="brief-group">
        <h3>Claims history</h3>
        {brief.losses.map((row, i) => (
          <Row key={i} row={row} />
        ))}
      </div>
      {brief.changes.length > 0 && (
        <div className="brief-group">
          <h3>What changed</h3>
          {brief.changes.map((row, i) => (
            <Row key={i} row={row} delta />
          ))}
        </div>
      )}
      <div className="brief-group">
        <h3>Risk & coverage</h3>
        {brief.profile.map((row, i) => (
          <Row key={i} row={row} />
        ))}
      </div>
      <div className="brief-group">
        <h3>Broker instruction</h3>
        <Cite value={brief.email} />
      </div>
      {s.research && (
        <div className="brief-group" data-testid="handed-sources">
          <h3>AI evidence kept by {PEOPLE[s.research.by].name}</h3>
          {pinned(s).map((p) => (
            <Row key={p.id} row={{ label: p.title, values: [{ text: p.text, source: p.source }] }} />
          ))}
        </div>
      )}
    </>
  )
  if (compact)
    return (
      <details className="decision-sources">
        <summary>Inspect decision brief and sources</summary>
        {facts}
      </details>
    )
  return (
    <section className="card decision-brief" data-testid="decision-brief">
      <div className="card-title">
        <h2>
          <FileCheck2 />
          Decision brief
        </h2>
        <button className="link" onClick={() => open('appetite')}>
          <BookOpen />
          {brief.guide}
        </button>
      </div>
      <div className="brief-head">
        <div>
          <small>Total insured value</small>
          <strong>{usd(v.value)}</strong>
          <div className="source-row">
            {brief.total.map((t, i) => (
              <SourceLink
                key={i}
                refTo={t.source}
                label={i ? 'Schedule · ' + t.source.field : 'Application'}
              />
            ))}
          </div>
        </div>
        <div>
          <small>{role.short} quote authority</small>
          <strong>{Number.isFinite(limit) ? usd(limit) : 'Chief'}</strong>
          <button className="link" onClick={() => open('appetite')}>
            {higher ? 'Above limit' : exception ? 'Guide exception' : 'Within authority'}
          </button>
        </div>
      </div>
      <div className={'brief-guidance ' + (higher || exception ? 'requires' : '')}>
        {higher || exception ? <FileClock /> : <ShieldCheck />}
        <div>
          <b>
            {referred
              ? 'Referral for your review'
              : exception
                ? 'Referral required'
                : higher
                  ? 'Higher quote authority needed'
                  : 'Ready for a human decision'}
          </b>
          <p>{action}</p>
          {referred && <Cited title="Referral evidence" rows={prior?.cited} />}
          {brief.exceptions.map((item, i) => (
            <Cite value={item} key={i} />
          ))}
        </div>
      </div>
      <ValueProof fold />
      {v.note && (
        <div className="assistant-note">
          <b>
            {PEOPLE[v.by].name} · {fmtDate(v.time, false)}
          </b>
          <p>{v.note}</p>
        </div>
      )}
      {facts}
    </section>
  )
}
