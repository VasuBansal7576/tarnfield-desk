'use client'
import { AgentStrip, type useAgentReview } from './AgentReview'
import { remainingLines } from '../domain/secondLook'
import { Workbench, ProposedChanges, StatementReview, useReplacement, CaseProgress } from './Workbench'
import { ValueProof } from './Proof'
import { DecisionBrief } from './DecisionBrief'
import { CorrectionCard, InstructionLock, RequestTracker } from './BrokerReview'
import { outstandingValues } from '../domain/values'
import { hasOpenHold, unresolved } from '../domain/scope'
import {
  AlertTriangle,
  ScanSearch,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileCheck2,
  Flag,
  History,
  MapPin,
  UserRound,
  Workflow,
} from 'lucide-react'
import {
  activeFiles,
  current,
  source,
  usd,
  writerFor,
  GUIDE,
  PEOPLE,
  DOC_TYPES,
  type DocumentFile,
  type Finding,
} from '../domain/model'
import {
  canClearScope,
  scopeImpact,
  interests,
  reviewedSheet,
  exclusionOffer,
  type ScopeImpact,
} from '../domain/scope'
import {
  useWorkspace,
  Avatar,
  fmtDate,
  fmtTime,
  SourceLink,
  Hint,
  DocIcon,
  initials,
  isClosed,
  lineNames,
  shortNote,
  mainField,
  versionOptions,
} from './shared'
import type { ReactNode } from 'react'

function ValueSource({ file, value, field }: { file: DocumentFile; value: number; field: string }) {
  const { inspect } = useWorkspace()
  return (
    <button
      type="button"
      className="figure-box"
      onClick={() => inspect(source(file, field))}
      data-source={file.kind}
    >
      <span className="figure-label">
        <DocIcon file={file} small />
        {DOC_TYPES[file.kind]}
      </span>
      <strong>{usd(value)}</strong>
      <span className="figure-foot">
        {file.type === 'pdf' ? 'Page ' + (file.marks[field]?.page || 1) : 'Cells ' + field}
        <ScanSearch />
      </span>
    </button>
  )
}
function Conflict() {
  const { s } = useWorkspace()
  const a = current(s, 'application')!,
    b = current(s, 'schedule')!
  const v = a.application!.value!,
    w = b.sheet!.total!
  const individual = !!exclusionOffer(s)
  return (
    <section className="card conflict">
      <div className="alert-head">
        <span className="sign">
          <AlertTriangle />
        </span>
        <div>
          <h2>Insured values don’t match</h2>
          <p>
            The {usd(Math.abs(v - w))} difference{' '}
            {individual
              ? 'depends on the broker’s location instruction.'
              : writerFor(v) !== writerFor(w)
                ? 'changes who can approve a quote.'
                : 'needs confirmation from the broker.'}
          </p>
        </div>
      </div>
      <div className="figure-grid">
        <ValueSource file={a} value={v} field="value" />
        <ValueSource file={b} value={w} field={b.sheet!.totalRef} />
      </div>
    </section>
  )
}
function Impact({ effect }: { effect: ScopeImpact }) {
  const { s } = useWorkspace()
  const m = s.messages.at(-1)!
  return (
    <section className="card issue impact">
      <div className="alert-head">
        <span className="sign">
          <AlertTriangle />
        </span>
        <div>
          <h2>The broker’s instruction changes the value</h2>
          <p>
            The filed schedule still includes the {interests[effect.component]} at {effect.site}.
          </p>
        </div>
      </div>
      <div className="impact-quote">
        <p>“{effect.sentence}”</p>
        <SourceLink refTo={effect.message} label={m.from + ' · ' + effect.message.field} />
      </div>
      <div className="impact-calc">
        <div>
          <small>Filed total</small>
          <strong>{usd(effect.current)}</strong>
          <SourceLink refTo={effect.total} label={'Cell ' + effect.total.field} />
        </div>
        <div>
          <small>Remove {interests[effect.component]}</small>
          <strong>−{usd(effect.delta)}</strong>
          <SourceLink refTo={effect.field} label={'Cell ' + effect.field.field} />
        </div>
        <div>
          <small>If confirmed</small>
          <strong>{usd(effect.proposed)}</strong>
          <span>{PEOPLE[effect.authority].title}</span>
        </div>
      </div>
      <p className="impact-end">Illustration only. Request corrected forms before handoff.</p>
      <small>{m.reading.version} · Amounts calculated from workbook cells</small>
    </section>
  )
}
function Issue({ item }: { item: Finding }) {
  const { s, open, data } = useWorkspace()
  const ref = item.refs[0]
  const original = ref && s.files.find((f) => f.id === ref.file)
  const marked = original?.marks[ref?.field]
  if (item.code === 'pdf_disagreement' && marked?.disagreement) {
    const { kind, first, second } = marked.disagreement
    const schedule = current(s, 'schedule')
    const grid = schedule?.sheet
    return (
      <section className="card conflict" data-testid="pdf-disagreement">
        <div className="alert-head">
          <span className="sign">
            <AlertTriangle />
          </span>
          <div>
            <h2>{item.title}</h2>
            <p>
              {kind === 'appearance'
                ? 'The amount shown on the page differs from the value saved in the PDF field.'
                : 'An editable field covers an older printed amount.'}{' '}
              Confirm the intended value with the broker.
            </p>
          </div>
        </div>
        <div className="figure-grid">
          {[first, second].map((v, i) => (
            <SourceLink key={i} refTo={ref} style="figure-box">
              <span className="figure-label">
                {kind === 'appearance'
                  ? i
                    ? 'Saved field'
                    : 'Visible on form'
                  : i
                    ? 'Typed amount'
                    : 'Original print'}
              </span>
              <strong>{v}</strong>
              <span className="figure-foot">
                Application · page {marked.page} <ScanSearch />
              </span>
            </SourceLink>
          ))}
        </div>
        {schedule && grid?.total && (
          <div className="source-row">
            <SourceLink refTo={source(schedule, grid.totalRef)} label={'Schedule · ' + usd(grid.total)} />
            <span>Both PDF amounts remain unverified.</span>
          </div>
        )}
      </section>
    )
  }
  return (
    <section className={'card issue ' + (item.exception ? 'exception' : '')}>
      <div className="alert-head">
        <span className="sign">{item.exception ? <Flag /> : <AlertTriangle />}</span>
        <div>
          <h2>{item.title}</h2>
          <p>{item.detail}</p>
          {item.exception &&
            (isClosed(s) ? (
              <p>
                {s.decisions.at(-1)?.exceptionApproval
                  ? 'Exception approved by ' +
                    PEOPLE[s.owner].name +
                    '. ' +
                    s.decisions.at(-1)!.exceptionApproval
                  : 'Referred and reviewed by ' + PEOPLE[s.owner].name + '.'}
              </p>
            ) : (
              <p>A human referral is required, even below $10M.</p>
            ))}
          <div className="source-row">
            {item.refs.map((r, i) => (
              <SourceLink key={i} refTo={r} />
            ))}
          </div>
          {s.stage === 'review' &&
            data.role === 'assistant' &&
            item.group === 'scope' &&
            canClearScope(s) &&
            (!current(s, 'schedule')?.sheet?.optionalLastSite || !!exclusionOffer(s)) && (
              <button className="link" onClick={() => open('scope')}>
                Review instruction{' '}
              </button>
            )}
          {s.stage === 'review' &&
            data.role === 'assistant' &&
            item.code === 'versions' &&
            !!versionOptions(s).length && (
              <button className="link" onClick={() => open('versions')}>
                Compare versions{' '}
              </button>
            )}
        </div>
      </div>
    </section>
  )
}
function Confirmed() {
  const { s, open } = useWorkspace()
  const a = current(s, 'application')!,
    b = current(s, 'schedule')!
  const needsReading = !s.verification && remainingLines(s)
  const done = isClosed(s),
    last = s.decisions.at(-1)
  const state = done
    ? s.stage === 'quoted'
      ? 'Quote approved'
      : 'Decline recorded'
    : s.stage === 'referred'
      ? 'Referred to ' + PEOPLE[s.owner].title.toLowerCase()
      : s.verification
        ? 'Verified by ' + PEOPLE[s.verification.by].name
        : 'Values match'
  return (
    <section className="card matching">
      <div className="matched-top">
        <span className="sign">
          <CheckCircle2 />
        </span>
        <h2>{state}</h2>
        {done && last && (
          <button className="link" onClick={() => open('receipt')}>
            {last.receipt}
            <ScanSearch />
          </button>
        )}
      </div>
      <div className="value-line">
        <strong>{usd(s.analysis.amount)}</strong>
        <span>Total insured value</span>
      </div>
      <div className="source-row">
        <SourceLink refTo={source(a, 'value')} />
        <SourceLink refTo={source(b, b.sheet!.totalRef)} />
      </div>
      {a.marks.value?.typedLabel && (
        <p className="typed-evidence">
          <CheckCircle2 />
          The saved amount matches the visible entry under “{a.marks.value.typedLabel}”.
        </p>
      )}
      {needsReading && needsReading.length > 0 && (
        <div className="residual-preview">
          <strong>Check the broker’s wording</strong>
          {needsReading.slice(0, 2).map((r) => (
            <p key={r.ref.field}>
              {r.text} <SourceLink refTo={r.ref} label={r.ref.field} />
            </p>
          ))}
          <small>
            {needsReading.length} {needsReading.length === 1 ? 'line needs' : 'lines need'} your explanation
            before handoff
          </small>
        </div>
      )}
      <ValueProof fold={done} />
      <div className="guidance">
        {done || s.stage === 'referred' ? (
          <>
            <b>{PEOPLE[last!.by].name}</b> · {last!.reason}
          </>
        ) : (
          s.analysis.recommendation
        )}
      </div>
    </section>
  )
}
function Field({
  label,
  file,
  id,
  children,
}: {
  label: string
  file?: DocumentFile
  id?: string
  children: ReactNode
}) {
  return (
    <div className="datum">
      <dt>{label}</dt>
      <dd>
        {file && id && file.marks[id] ? (
          <SourceLink refTo={source(file, id)} style="inline-data">
            {children}
          </SourceLink>
        ) : (
          children
        )}
      </dd>
    </div>
  )
}
function Details() {
  const { s, inspect } = useWorkspace()
  const f = current(s, 'application'),
    a = f?.application,
    b = current(s, 'schedule')
  if (!a || !f) return null
  return (
    <section className="card details">
      <div className="card-title">
        <h2>
          <Building2 />
          Risk details
        </h2>
        <button className="link" onClick={() => inspect(source(f, 'insured'))}>
          Application <ScanSearch />
        </button>
      </div>
      <dl className="fact-grid">
        <Field label="Industry" file={f} id="industry">
          {a.industry || 'Missing'}
        </Field>
        <Field label="Proposed effective date" file={f} id="term">
          {fmtDate(a.term)}
        </Field>
        <Field label="Coverage requested" file={f} id="lines">
          {lineNames(a.lines)}
        </Field>
        {a.lines.includes('GL') && (
          <Field label="General liability limit" file={f} id="gl">
            {a.gl ? usd(a.gl) : 'Missing'}
          </Field>
        )}
        {!!a.aggregate && (
          <Field label="Liability aggregate" file={f} id="aggregate">
            {usd(a.aggregate)}
          </Field>
        )}
        {!!a.sales && (
          <Field label="Annual sales" file={f} id="sales">
            {usd(a.sales)}
          </Field>
        )}
      </dl>
      {b?.sheet && (
        <div className="locations">
          <div className="mini-title">
            <h3>
              <MapPin />
              Insured locations <span className="counter">{reviewedSheet(s)?.sites.length}</span>
            </h3>
            <SourceLink refTo={source(b, b.sheet.totalRef)} label="Schedule" />
          </div>
          <div className="table-scroll">
            <table className="tiny-table">
              <thead>
                <tr>
                  <th>Location</th>
                  <th>Construction</th>
                  <th className="numeric">Insured value</th>
                </tr>
              </thead>
              <tbody>
                {b.sheet.sites.map((site) => (
                  <tr key={site.id}>
                    <td>
                      <SourceLink style="inline-data" refTo={source(b, site.stateCell)}>
                        {site.address}
                        {site.state ? ', ' + site.state : ''}
                      </SourceLink>
                      {site.scope === 'See email' && (
                        <small className="warm">
                          {' '}
                          {site.id === s.scopeReview?.excluded?.site
                            ? 'Excluded by broker'
                            : s.scopeReview
                              ? 'Reviewed'
                              : 'Check email'}
                        </small>
                      )}
                      {site.excludedBuilding && (
                        <SourceLink refTo={source(b, site.excludedBuilding)} label="Building excluded" />
                      )}
                    </td>
                    <td>
                      <SourceLink style="inline-data" refTo={source(b, site.buildCell)}>
                        {site.construction || 'Missing'}
                      </SourceLink>
                    </td>
                    <td className="numeric">
                      <SourceLink style="inline-data" refTo={source(b, site.cell)}>
                        {usd(site.amount)}
                      </SourceLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {b.sheet.factor === 1000 && (
            <small className="muted">Source figures in thousands, converted to whole USD.</small>
          )}
        </div>
      )}
    </section>
  )
}
function Claims() {
  const { s } = useWorkspace()
  const all = activeFiles(s).filter((f) => f.history)
  return all.map((f) => {
    const h = f.history!
    const age = Math.round((Date.parse(GUIDE.asOf) - Date.parse(h.issued)) / 86400000)
    return (
      <section className="card details" key={f.id}>
        <div className="card-title">
          <h2>
            <History />
            Claims history
          </h2>
          <SourceLink label="Loss run" refTo={source(f, 'start')} />
        </div>
        {f.insured !== s.analysis.insured && (
          <Hint tone="amber">Reported for {f.insured}. Verify the legal entity.</Hint>
        )}
        <dl className="fact-grid">
          <Field label="Reported periods" file={f} id="start">
            {h.spans.map(([a, b]) => (
              <span className="period" key={a + b}>
                {fmtDate(a)} – {fmtDate(b)}
              </span>
            ))}
          </Field>
          <Field label="Issue date" file={f} id="issued">
            {fmtDate(h.issued)}{' '}
            {Number.isFinite(age) && (
              <small className={age > 90 || age < 0 ? 'warm' : 'dim'}>({age} days old)</small>
            )}
          </Field>
          <Field label="Claims" file={f} id="claims">
            {h.claims ?? 'Unconfirmed'} {h.status && '· ' + h.status}
          </Field>
          <Field label="Total incurred" file={f} id={f.marks.incurred ? 'incurred' : 'paid'}>
            {usd(h.incurred)}
          </Field>
          {f.marks.reserve && (
            <Field label="Open reserves" file={f} id="reserve">
              {f.marks.reserve.text}
            </Field>
          )}
          <Field label="Lines covered" file={f} id="lines">
            {lineNames(h.lines)}
          </Field>
        </dl>
        {h.description && (
          <div className="more-detail">
            <SourceLink style="inline-data" refTo={source(f, 'description')}>
              {h.description}
            </SourceLink>{' '}
            · {fmtDate(h.date)}
          </div>
        )}
      </section>
    )
  })
}
function Checklist() {
  const { s, open, inspect, page } = useWorkspace()
  const a = s.analysis,
    p = a.problems,
    grid = current(s, 'schedule'),
    form = current(s, 'application'),
    report = activeFiles(s).find((f) => f.history),
    total = reviewedSheet(s)?.total
  const sources = activeFiles(s)
  const these = (groups: string[]) => p.filter((t) => groups.includes(t.group))
  const fileProblems = these(['files'])
  const first = (d: DocumentFile | undefined, key?: string) =>
    d ? inspect(source(d, key || mainField(d))) : page('files')
  const checks = [
    {
      title: 'Required documents',
      detail: sources.length + ' current attachment' + (sources.length === 1 ? '' : 's'),
      ok: !fileProblems.length && !!(form && grid && report),
      view: () => page('files'),
    },
    {
      title: 'Insured value',
      detail:
        a.amount || (!these(['value']).length && form?.application?.value && form.application.value === total)
          ? 'Amounts agree'
          : 'Needs review',
      ok:
        !these(['value']).length &&
        !!form?.application?.value &&
        form.application.value === total &&
        !grid?.problems.length,
      view: () => open('analysis'),
    },
    {
      title: 'Building details',
      detail: grid?.sheet ? grid.sheet.sites.length + ' locations' : 'Missing schedule',
      ok: !!grid && !these(['locations']).length,
      view: () => first(grid, grid?.sheet?.sites[0]?.buildCell),
    },
    {
      title: 'Claims history',
      detail: a.historyYears != null ? a.historyYears + ' years · ' + a.age + ' days old' : 'Incomplete',
      ok:
        !these(['history']).length &&
        !p.some((t) => t.code === 'wrong_entity') &&
        !!report &&
        !!a.historyYears &&
        !report.problems.length,
      view: () => first(report, 'start'),
    },
    {
      title: 'Appetite guide',
      detail:
        a.exceptions.length && isClosed(s)
          ? 'Reviewed after referral'
          : a.exceptions.length
            ? 'Referral required'
            : form && grid
              ? 'Review rules'
              : 'Incomplete',
      ok:
        (!a.exceptions.length || isClosed(s)) &&
        !!form &&
        !!grid &&
        !these(['locations']).length &&
        !fileProblems.length,
      view: () => open('appetite'),
    },
    ...(these(['scope']).length || p.some((t) => t.code === 'broker_value')
      ? [{ title: 'Broker instruction', detail: 'Read the email', ok: false, view: () => page('mail') }]
      : []),
  ]
  const good = checks.filter((t) => t.ok).length
  return (
    <section className="card checklist">
      <div className="card-title">
        <h2>Review checklist</h2>
        <span className="check-count">
          {good} of {checks.length}
        </span>
      </div>
      <div className="check-list">
        {checks.map((c) => (
          <button
            key={c.title}
            className={'check-row ' + (c.ok ? 'passed' : 'flagged')}
            onClick={c.view}
            title={c.detail}
          >
            <span className="check-icon">{c.ok ? <Check /> : <span>!</span>}</span>
            <span>{c.title}</span>
            <ChevronRight />
          </button>
        ))}
      </div>
      <button className="card-foot" onClick={() => open('analysis')}>
        <Workflow />
        View agent checks
        <ChevronRight />
      </button>
    </section>
  )
}
function Broker() {
  const { s, page, data, open } = useWorkspace()
  const m = s.messages.at(-1)!
  const agency = current(s, 'application')?.application?.broker
  return (
    <section className="card broker">
      <div className="card-title">
        <h2>Broker message</h2>
        <time>{m.at ? fmtTime(m.at) : fmtTime(s.received)} ET</time>
      </div>
      <div className="contact">
        <span className="avatar brokerpic">{initials(m.from)}</span>
        <div>
          <b>{m.from}</b>
          <span title={m.sender}>{agency || m.sender}</span>
        </div>
      </div>
      <p className="snippet">{shortNote(m)}</p>
      <div className="row between wrap broker-links">
        <button className="link" onClick={() => page('mail')}>
          View thread
        </button>
        {data.role === s.owner && s.stage !== 'manual' && !isClosed(s) && !hasOpenHold(s) && (
          <button className="link" onClick={() => open('flag')} data-testid="flag-instruction">
            <Flag /> Flag instruction
          </button>
        )}
      </div>
    </section>
  )
}
function Documents() {
  const { s, page, inspect } = useWorkspace()
  return (
    <section className="card doc-list">
      <div className="card-title">
        <h2>Attachments</h2>
        <button className="link" onClick={() => page('files')}>
          View all
        </button>
      </div>
      {activeFiles(s).map((f) => (
        <button className="doc-short" key={f.id} onClick={() => inspect(source(f, mainField(f)))}>
          <DocIcon file={f} small />
          <span>{f.name}</span>
          <ScanSearch />
        </button>
      ))}
      {!s.files.length && <p className="muted">No attachments received.</p>}
    </section>
  )
}
function HandoffCard() {
  const { s, inspect } = useWorkspace()
  const v = s.verification
  if (!v) return null
  return (
    <section className="card hand-card">
      <div className="card-title">
        <h2>
          <FileCheck2 />
          Assistant handoff
        </h2>
        <span className="dim">{fmtDate(v.time, false)}</span>
      </div>
      <p>{v.note || 'All current documents were reviewed against the broker’s instructions.'}</p>
      <button
        className="link"
        onClick={() => inspect({ file: 'mail-' + s.messages.at(-1)!.number, field: v.evidence })}
      >
        Supporting email · {v.evidence} <ScanSearch />
      </button>
      <div className="actor-row">
        <Avatar role={v.by} />
        {PEOPLE[v.by].name} · {fmtTime(v.time)} ET
      </div>
    </section>
  )
}
export default function Overview({ review }: { review: ReturnType<typeof useAgentReview> }) {
  const { s, data, page, inspect } = useWorkspace()
  const plan = useReplacement()
  const a = s.analysis,
    manual = a.problems.some((p) => p.group === 'scope')
  const waiting = s.stage === 'waiting',
    effect = scopeImpact(s)
  const showBrief = !!s.verification && !isClosed(s)
  const amendments = outstandingValues(s)
  const hideInstruction =
    hasOpenHold(s) ||
    (unresolved(s).length > 0 && canClearScope(s) && !a.problems.some((p) => p.code === 'formula_scope'))
  const resolved = s.retired.map((id) => s.files.find((f) => f.id === id)!).filter(Boolean)
  const msgs = s.messages,
    last = msgs.at(-1)!
  return (
    <>
      <CaseProgress />
      <AgentStrip review={review} />
      <div className="overview workbench">
        <div className="primary-col stack">
          {s.returned && (
            <Hint tone="amber">
              <b>Returned by underwriting</b>
              <p>{s.returned}</p>
            </Hint>
          )}
          {s.manual && (
            <Hint>
              <b>Manual review requested by {PEOPLE[s.manual.by].name}</b>
              <p>{s.manual.reason}</p>
              <p>Quote, decline and referral are locked while evidence is unresolved.</p>
            </Hint>
          )}
          {plan && <ProposedChanges plan={plan} />}
          <InstructionLock />
          {!plan && <StatementReview />}
          {!plan && amendments.map((v) => <CorrectionCard key={v.line} notice={v} />)}
          {!plan && <RequestTracker />}
          {waiting && !s.sent.at(-1)?.questions?.length && (
            <section className="card status-note">
              <Clock3 />
              <div>
                <h2>Waiting for {last.from}</h2>
                <p>
                  The assistant requested clarification on {fmtDate(s.sent.at(-1)!.time)}. Review the request
                  or add a simulated reply.
                </p>
                <button className="link" onClick={() => page('mail')}>
                  View sent message
                </button>
              </div>
            </section>
          )}
          {!!resolved.length && !isClosed(s) && (
            <div className="correction">
              <History />
              <span>
                {resolved.length} earlier {resolved.length === 1 ? 'file was' : 'files were'} replaced.{' '}
                <button className="link" onClick={() => page('files')}>
                  Compare sources
                </button>
              </span>
            </div>
          )}
          {showBrief ? <DecisionBrief /> : !!a.amount && <Confirmed />}
          {a.problems
            .filter(
              (item) =>
                !plan &&
                !item.code.startsWith('broker_') &&
                !(amendments.length && item.code === 'conflict') &&
                !(item.code === 'scope' && hideInstruction) &&
                !(waiting && s.sent.at(-1)?.questions?.length && !item.internal),
            )
            .map((item, i) =>
              item.code === 'conflict' ? (
                <Conflict key={i} />
              ) : item.group === 'scope' && effect ? (
                <Impact key={i} effect={effect} />
              ) : (
                <Issue key={i} item={item} />
              ),
            )}
          {!showBrief && a.exceptions.map((item, i) => <Issue key={i} item={item} />)}
          {!effect &&
            !waiting &&
            manual &&
            data.role === 'assistant' &&
            canClearScope(s) &&
            !!a.draft &&
            !a.draftReviewOn && (
              <Hint>
                Only confirm the filed scope when the broker’s instructions support it. Otherwise, request
                corrected forms.
              </Hint>
            )}
          {s.scopeReview && (
            <section className="card hand-card">
              <h2>Instruction confirmed by {PEOPLE[s.scopeReview.by].name}</h2>
              {s.scopeReview.excluded && (
                <p>
                  <b>Excluded location {s.scopeReview.excluded.site}.</b> Only the remaining rows are included
                  in the insured value.
                </p>
              )}
              <p>{s.scopeReview.reason}</p>
              <button
                className="link"
                onClick={() => inspect({ file: 'mail-' + s.scopeReview!.turn, field: s.scopeReview!.line })}
              >
                See evidence <ScanSearch />
              </button>
            </section>
          )}
          {!showBrief && <HandoffCard />}
          {showBrief ? (
            <details className="full-evidence">
              <summary>Show detailed fields & loss runs</summary>
              <div className="stack">
                <Details />
                <Claims />
              </div>
            </details>
          ) : (
            <>
              <Details />
              <Claims />
            </>
          )}
        </div>
        <div className="secondary-col stack">
          <Workbench key={s.id + '-' + s.rev + '-' + data.role} plan={plan} />
          <Checklist />
          <Broker />
          <Documents />
          <div className="aside-footer">
            <UserRound />
            Assigned to {PEOPLE[s.owner].name}
          </div>
        </div>
      </div>
    </>
  )
}
