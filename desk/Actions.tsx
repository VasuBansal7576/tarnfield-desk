'use client'
import { remainingLines, specialistTargets } from '../domain/secondLook'
import { hasScans } from '../domain/scan'
import { comparePeriods } from '../domain/renewal'
import { HandoffSources, useHandoffSources } from './AgentReview'
import { ValueProof } from './Proof'
import { CiteEvidence } from './Cited'
import { DecisionBrief, VersionChanges } from './DecisionBrief'
import { handoffNote } from '../domain/brief'
import { useState, type ReactNode } from 'react'
import { ArrowRight, ScanSearch, FileCheck2, FileClock, Save, Send, Flag, Mail, Scale } from 'lucide-react'
import {
  PEOPLE,
  AMOUNT_MISMATCH,
  GUIDE,
  INTENTS,
  DOC_TYPES,
  current,
  lines,
  activeFiles,
  attachmentHolds,
  source,
  usd,
  availableTarget,
  type Decision,
  type DocumentFile,
  type Writer,
} from '../domain/model'
import {
  Modal,
  Footer,
  Hint,
  SourceLink,
  DocIcon,
  docValue,
  mainField,
  versionOptions,
  useWorkspace,
  shortId,
} from './shared'
import { brokerPlan, compose } from '../domain/requests'
import {
  supportingLines,
  exclusionOffer,
  reviewedSheet,
  scopeGate,
  hasOpenHold,
  releaseChoices,
} from '../domain/scope'

// An attestation applies to the exact fields the person reviewed. Editing any
// of them, even changing a selection back, requires another confirmation.
export function useReviewedField<T>(initial: T, confirm: (approved: boolean) => void) {
  const [value, setValue] = useState(initial)
  function change(next: T) {
    setValue(next)
    confirm(false)
  }
  return [value, change] as const
}

function Reason({
  value,
  set,
  label = 'Reason',
  placeholder,
}: {
  value: string
  set: (v: string) => void
  label?: string
  placeholder: string
}) {
  return (
    <label className="field">
      {label}
      <textarea
        className="input"
        rows={3}
        value={value}
        minLength={12}
        maxLength={1500}
        onChange={(e) => set(e.target.value)}
        placeholder={placeholder}
        required
      />
      <small>
        {value.trim().length < 12 ? 'Include at least 12 characters.' : 'Saved in the decision history.'}
      </small>
    </label>
  )
}
export function Approval({
  value,
  set,
  children,
}: {
  value: boolean
  set: (v: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="checkbox confirm">
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}
export function Draft({ inline = false }: { inline?: boolean } = {}) {
  const { s, run, busy, now } = useWorkspace()
  const plan = brokerPlan(s, now)
  const [approve, confirm] = useState(false)
  const [body, edit] = useReviewedField(s.draft ?? plan.draft, confirm)
  const [questionIds, track] = useReviewedField(s.draftQuestions ?? plan.toAsk.map((q) => q.id), confirm)
  const selected = plan.toAsk.filter((q) => questionIds.includes(q.id))
  const generated = compose(s, s.analysis.insured, selected, plan.reminder)
  const valid = body.trim().length >= 20 && (!plan.reminder || !!selected.length)
  function toggle(id: string) {
    const next = questionIds.includes(id) ? questionIds.filter((x) => x !== id) : [...questionIds, id]
    if (body === generated)
      edit(
        compose(
          s,
          s.analysis.insured,
          plan.toAsk.filter((q) => next.includes(q.id)),
          plan.reminder,
        ),
      )
    track(next)
  }
  if (inline)
    return (
      <section
        className="card task-card mail-task"
        data-current-task="draft"
        data-unsaved={approve || body !== (s.draft ?? plan.draft) || selected.length !== plan.toAsk.length}
      >
        <header>
          <Mail />
          <h2>{plan.reminder ? 'Follow up' : 'Broker request'}</h2>
          <span>Draft</span>
        </header>
        <div className="task-body">
          <div className="address-line">
            <span>To</span>
            <b>{s.messages[0].from}</b>
            <small>{s.messages[0].sender}</small>
          </div>
          <textarea
            aria-label="Broker request"
            data-first
            className="mail-paper"
            maxLength={4000}
            value={body}
            onChange={(e) => edit(e.target.value)}
            rows={11}
          />
          <details className="choose-questions">
            <summary>
              {selected.length} of {plan.toAsk.length} items included
            </summary>
            {plan.toAsk.map((q) => (
              <label key={q.id} className="checkbox">
                <input type="checkbox" checked={questionIds.includes(q.id)} onChange={() => toggle(q.id)} />
                {q.title}
              </label>
            ))}
            {body !== generated && (
              <small>Check which questions your edited text covers. Your wording is preserved.</small>
            )}
          </details>
          <Approval value={approve} set={confirm}>
            I checked the request and recipient.
          </Approval>
          <div className="task-actions">
            <button
              title="Save draft"
              aria-label="Save draft"
              className="btn"
              disabled={busy || !valid}
              onClick={() =>
                void run(
                  { op: 'act', action: { type: 'draft', body, questionIds } },
                  'Draft saved in Messages.',
                )
              }
            >
              <Save />
            </button>
            <button
              data-testid="send-inline"
              className="btn primary"
              disabled={busy || !approve || !valid}
              onClick={() =>
                void run(
                  { op: 'act', action: { type: 'send', body, approve, questionIds } },
                  'Recorded in the simulated outbox.',
                )
              }
            >
              <Send />
              {plan.reminder ? 'Record follow-up' : 'Send request'}
            </button>
          </div>
          <small className="local-only">Simulated outbox only</small>
        </div>
      </section>
    )
  return (
    <Modal
      title={plan.reminder ? 'Review follow-up' : 'Request clarification'}
      subtitle="Assistant review · simulated broker email"
      wide="large"
    >
      <div className="modal-body scroll stack">
        <div className="mail-fields">
          <div>
            <span>To</span>
            <b>{s.messages[0].from}</b> &lt;{s.messages[0].sender}&gt;
          </div>
          <div>
            <span>Subject</span>Re: {s.messages[0].subject.replace(/^(re:\s*)+/i, '')}
          </div>
        </div>
        {!!plan.toAsk.length && (
          <div className="question-picker">
            <h3>Questions covered by this message</h3>
            {plan.toAsk.map((q) => (
              <label className="checkbox" key={q.id}>
                <input type="checkbox" checked={questionIds.includes(q.id)} onChange={() => toggle(q.id)} />
                {q.title}
              </label>
            ))}
            {body !== generated && (
              <small>
                Custom wording is preserved. Check the questions you actually asked so they can be tracked.
              </small>
            )}
          </div>
        )}
        <label className="field">
          Message
          <textarea
            rows={10}
            maxLength={4000}
            className="input draft-text"
            autoComplete="off"
            value={body}
            onChange={(e) => edit(e.target.value)}
            placeholder="Tell the broker what needs clarification."
          />
        </label>
        <div className="source-row">
          {selected
            .flatMap((p) => p.refs)
            .slice(0, 8)
            .map((src, i) => (
              <SourceLink key={i} refTo={src} />
            ))}
        </div>
        <Approval value={approve} set={confirm}>
          I checked the figures and wording. Send this request to the simulated broker only.
        </Approval>
      </div>
      <Footer>
        <button
          className="btn"
          disabled={busy || !valid}
          onClick={() =>
            void run({ op: 'act', action: { type: 'draft', body, questionIds } }, 'Draft saved to Messages.')
          }
        >
          <Save />
          Save draft
        </button>
        <button
          className="btn primary"
          data-testid="send"
          disabled={!approve || busy || !valid}
          onClick={() =>
            void run(
              { op: 'act', action: { type: 'send', body, approve, questionIds } },
              'Request recorded. Waiting for the simulated broker.',
            )
          }
        >
          <Send />
          {plan.reminder ? 'Record follow-up' : 'Send request'}
        </button>
      </Footer>
    </Modal>
  )
}

function FilePick({ file }: { file: DocumentFile }) {
  const { inspect, s } = useWorkspace()
  const excluded = s.scopeReview?.excluded?.sheetId === file.id
  return (
    <button className="version-source" type="button" onClick={() => inspect(source(file, mainField(file)))}>
      <span>
        <DocIcon file={file} small />
        {file.name}
        <ScanSearch />
      </span>
      <b>{excluded ? usd(reviewedSheet(s)?.total) : docValue(file)}</b>
      {excluded && <small>Selected rows · {docValue(file)} before exclusion</small>}
      <small>
        Message {file.mail} · {shortId(file.id)}
      </small>
    </button>
  )
}
export function Compare() {
  const { s, busy, run, inspect } = useWorkspace()
  const m = s.messages.at(-1)!
  const options = versionOptions(s)
  const [reason, setReason] = useState('')
  const [choices, choose] = useState<Record<string, string>>({})
  const pairs = Object.entries(choices)
    .filter(([, v]) => !!v)
    .map(([old, value]) => ({ old, current: value }))
  return (
    <Modal
      title="Compare document versions"
      subtitle="Confirm replacements against the broker’s reply."
      wide="large"
    >
      <div className="modal-body scroll stack">
        <div className="broker-quote">
          <div className="row between wrap">
            <b>
              {m.from} · Message {m.number}
            </b>
            <button className="link" onClick={() => inspect({ file: 'mail-' + m.number, field: '' })}>
              Original message
              <ScanSearch />
            </button>
          </div>
          <p className="pre-line">{m.body || m.subject}</p>
        </div>
        {options.map(({ old, candidates }) => (
          <div className="versions" key={old.id}>
            <h3>{DOC_TYPES[old.kind]}</h3>
            <div className="compare">
              <FilePick file={old} />
              <ArrowRight />
              <div className="stack tight">
                {candidates.map((c) => (
                  <FilePick key={c.id} file={c} />
                ))}
              </div>
            </div>
            {candidates.length === 1 && <VersionChanges old={old} next={candidates[0]} />}
            {candidates.length === 1 ? (
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={!!choices[old.id]}
                  onChange={(e) => choose({ ...choices, [old.id]: e.target.checked ? candidates[0].id : '' })}
                />
                Replace the copy from message {old.mail} with the one from message {candidates[0].mail}.
              </label>
            ) : (
              <select
                aria-label={'Replacement for ' + old.name}
                className="input"
                value={choices[old.id] || ''}
                onChange={(e) => choose({ ...choices, [old.id]: e.target.value })}
              >
                <option value="">Keep both for now</option>
                {candidates.map((f) => (
                  <option key={f.id} value={f.id}>
                    Use message {f.mail} · {f.name} · {docValue(f)}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
        <Reason
          label="Why is this the current version?"
          value={reason}
          set={setReason}
          placeholder="Describe what the broker confirmed and what changed."
        />
        <small className="muted">
          The earlier documents remain available in Documents and the audit pack.
        </small>
      </div>
      <Footer>
        <button
          data-testid="confirm-versions"
          className="btn primary"
          disabled={busy || !pairs.length || reason.trim().length < 12}
          onClick={() =>
            void run(
              { op: 'act', action: { type: 'select', pairs, reason } },
              'Current files confirmed. All checks rerun.',
            )
          }
        >
          <FileClock />
          Confirm versions
        </button>
      </Footer>
    </Modal>
  )
}
function LinePick({
  value,
  set,
  scope = false,
}: {
  value: string
  set: (line: string) => void
  scope?: boolean
}) {
  const { s, inspect } = useWorkspace()
  const m = s.messages.at(-1)!
  const candidates = (
    scope ? (hasOpenHold(s) ? releaseChoices(s) : scopeGate(s).choices) : supportingLines(m)
  )
    .filter((t) => t.text !== current(s, 'application')?.application?.broker)
    .sort((a, b) => Number(m.reading.lines.includes(b.id)) - Number(m.reading.lines.includes(a.id)))
  return (
    <div className="stack tight line-pick">
      <div className="row between wrap">
        <h3>Choose the broker’s supporting line</h3>
        <button className="link" onClick={() => inspect({ file: 'mail-' + m.number, field: '' })}>
          Full message
          <ScanSearch />
        </button>
      </div>
      {candidates.map((t) => (
        <label className={'line-choice ' + (value === t.id ? 'selected' : '')} key={t.id}>
          <input
            type="radio"
            name="supporting-line"
            checked={value === t.id}
            value={t.id}
            onChange={() => set(t.id)}
          />
          <code>{t.id}</code>
          <span>
            {t.text}
            {m.reading.lines.includes(t.id) && <small className="line-cited">Reader citation</small>}
          </span>
        </label>
      ))}
      {!candidates.length && <Hint tone="amber">Request a written clarification before handoff.</Hint>}
    </div>
  )
}

/** A reviewer may make the desk more restrictive without rewriting what the
 * original reader said or turning their own words into broker evidence. */
export function FlagInstruction() {
  const { s, busy, run } = useWorkspace()
  const [approve, confirm] = useState(false)
  const [line, pick] = useReviewedField('', confirm)
  const [kind, change] = useReviewedField('', confirm)
  const [reason, explain] = useReviewedField('', confirm)
  const latest = s.messages.at(-1)!
  const clarification = s.readingFlags?.some((f) => f.turn === latest.number && f.kind === 'clarify')
  return (
    <Modal
      title="Flag broker instruction"
      subtitle={s.analysis.insured + ' · Message ' + latest.number}
      wide="large"
    >
      <div className="modal-body scroll stack">
        <Hint tone="amber">
          This stops handoff and quote decisions.{' '}
          {s.verification
            ? 'Underwriting will return the file to the assistant and withdraw the earlier verification. '
            : ''}
          The original reading stays in the history.
        </Hint>
        <LinePick value={line} set={pick} />
        <label className="field">
          What needs attention?
          <select
            className="input"
            data-testid="flag-kind"
            value={kind}
            onChange={(e) => change(e.target.value)}
          >
            <option value="">Choose a reason</option>
            <option value="hold">Pause the file and all broker contact</option>
            <option value="clarify" disabled={clarification}>
              Clarify a change or uncertain instruction{clarification ? ' (already flagged)' : ''}
            </option>
          </select>
          {kind && (
            <small>
              {kind === 'hold'
                ? 'A later written release must be checked before work resumes.'
                : 'A later written clarification or corrected forms will be required.'}
            </small>
          )}
        </label>
        <Reason
          value={reason}
          set={explain}
          label="What did the reader miss?"
          placeholder="Explain the issue for the next reviewer."
        />
        <Approval value={approve} set={confirm}>
          I checked the original message and want to stop this file for review.
        </Approval>
      </div>
      <Footer>
        <button
          className="btn primary"
          data-testid="save-flag"
          disabled={busy || !approve || !kind || !line || reason.trim().length < 12}
          onClick={() =>
            void run(
              { op: 'act', action: { type: 'flag', kind, line, reason, approve } },
              kind === 'hold'
                ? 'File paused pending written release.'
                : 'Instruction flagged for clarification.',
            )
          }
        >
          <Flag />
          Flag for review
        </button>
      </Footer>
    </Modal>
  )
}
export function Scope() {
  const { s, run, busy, open } = useWorkspace()
  const [approve, confirm] = useState(false)
  const [line, pick] = useReviewedField('', confirm)
  const [reason, explain] = useReviewedField('', confirm)
  const [exclude, setExclude] = useReviewedField(false, confirm)
  const release = hasOpenHold(s)
  const offer = release ? null : exclusionOffer(s)
  const m = s.messages.at(-1)!
  return (
    <Modal
      title={release ? 'Verify written release' : 'Review broker instructions'}
      subtitle="A person must resolve any change or uncertainty."
      wide="large"
    >
      <div className="modal-body scroll stack">
        <Hint tone="amber">
          {release
            ? 'Confirm the written permission to resume work. All other checks stay in place.'
            : 'Only confirm when the current documents reflect the requested property coverage. If scope or values have changed, obtain corrected files first.'}
        </Hint>
        {attachmentHolds(s).map((item) => (
          <div className="broker-quote" key={item.source.file + item.source.field}>
            <b>Pause in the attached document · Message {item.mail}</b>
            <p>{item.detail}</p>
            <SourceLink refTo={item.source} label="Read the pause on the original" />
          </div>
        ))}
        {s.messages
          .filter((x) => x.number > (s.scopeReview?.turn ?? 0))
          .map((x) => (
            <div key={x.hash} className="broker-quote">
              <b>
                Message {x.number} · {INTENTS[x.reading.intent]}
              </b>
              <p className="pre-line">
                {x.subject}
                {'\n'}
                {x.body}
              </p>
              <small>{x.reading.version}</small>
            </div>
          ))}
        <div className="source-row">
          {activeFiles(s)
            .filter((f) => !!f.sheet || !!f.application)
            .map((f) => (
              <SourceLink key={f.id} refTo={source(f, mainField(f))} />
            ))}
        </div>
        <LinePick value={line} set={pick} scope />
        {offer && (
          <label className="checkbox">
            <input type="checkbox" checked={exclude} onChange={(e) => setExclude(e.target.checked)} />
            Exclude {offer.site.address} ({usd(offer.site.amount)}) under the broker’s written direction at{' '}
            {offer.line.id}. The filed subtotal and remaining rows agree at {usd(offer.sum)}.
          </label>
        )}
        <Reason
          value={reason}
          set={explain}
          label={
            release
              ? 'Why does this message lift the earlier pause?'
              : 'How does the current file reflect these instructions?'
          }
          placeholder="Account for each site, coverage change and any earlier pause."
        />
        <Approval value={approve} set={confirm}>
          {release ? (
            'I verified the broker’s written permission to resume this file.'
          ) : (
            <>
              I reviewed all {m.number} incoming {m.number === 1 ? 'message' : 'messages'}. The current scope
              is accurate.
            </>
          )}
        </Approval>
      </div>
      <Footer>
        {s.analysis.draft && !s.analysis.draftReviewOn && (
          <button className="btn" onClick={() => open('draft')}>
            Ask broker
          </button>
        )}
        <button
          className="btn primary"
          disabled={
            busy ||
            !line ||
            !approve ||
            reason.trim().length < 12 ||
            (!!offer && (!exclude || line !== offer.line.id))
          }
          onClick={() =>
            void run(
              {
                op: 'act',
                action: {
                  type: release ? 'release' : 'scope',
                  line,
                  approve,
                  reason,
                  ...(offer && exclude ? { exclude: offer.site.id } : {}),
                },
              },
              release
                ? 'Pause lifted. The remaining checks are still required.'
                : 'Instruction confirmed. File checks rerun.',
            )
          }
        >
          {release ? 'Lift broker pause' : 'Confirm scope'}
        </button>
      </Footer>
    </Modal>
  )
}
export function Handoff() {
  const reader = useHandoffSources()
  const { s, busy, run, error, fail, open } = useWorkspace()
  const [approve, confirm] = useState(false)
  const latest = s.messages.at(-1)!
  const suggestion =
    s.scopeReview?.turn === latest.number
      ? s.scopeReview.line
      : latest.reading.lines.length === 1 &&
          supportingLines(latest).some((x) => x.id === latest.reading.lines[0])
        ? latest.reading.lines[0]
        : ''
  const [line, pick] = useReviewedField(suggestion, confirm)
  const [note, setNote] = useReviewedField(handoffNote(s), confirm)
  const [amount, setAmount] = useReviewedField('', confirm)
  const periods = comparePeriods(current(s, 'schedule')?.sheet)
  const [column, setColumn] = useReviewedField('', confirm)
  const [location, enterLocation] = useReviewedField('', confirm)
  const locationValue = Number(location.trim().replace(/^\$/, '').replaceAll(',', ''))
  const ready =
    !periods ||
    Boolean(
      column &&
      /^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(location.trim()) &&
      Number.isSafeInteger(locationValue) &&
      locationValue > 0,
    )
  const residual = remainingLines(s)
  const [acknowledged, acknowledge] = useReviewedField<string[]>([], confirm)
  const [why, explain] = useReviewedField('', confirm)
  const checkedMail =
    !residual.length || (residual.every((r) => acknowledged.includes(r.ref.field)) && why.trim().length >= 12)
  const mailReview = residual.length ? { mailReview: { lines: acknowledged, reason: why } } : {}
  const periodCheck = periods
    ? {
        renewalCheck: {
          header: column,
          cell: column[0] + periods.focus.site.cell.slice(1),
          amount: locationValue,
        },
      }
    : {}
  const [reading, setReading] = useReviewedField<string>(
    s.scopeReview?.turn === latest.number
      ? 'same'
      : ['other', 'same'].includes(latest.reading.intent) && suggestion
        ? latest.reading.intent
        : '',
    confirm,
  )
  const value = Number(amount.trim().replace(/^\$/, '').replaceAll(',', ''))
  const valid =
    /^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(amount.trim()) && Number.isSafeInteger(value) && value > 0
  return (
    <Modal title="Verify & hand off" subtitle={s.analysis.insured + ' · ' + s.id} wide="large">
      <div className="modal-body scroll stack">
        <Hint tone={s.analysis.exceptions.length ? 'amber' : 'blue'}>{s.analysis.recommendation}</Hint>
        <ValueProof />
        {periods && (
          <div className="period-confirm">
            <label className="field">
              Value column for the policy starting {current(s, 'application')?.application?.term}
              <select
                data-testid="period-column"
                className="input"
                value={column}
                onChange={(e) => {
                  setColumn(e.target.value)
                  enterLocation('')
                  fail('')
                }}
              >
                <option value="">Check the schedule heading</option>
                {[periods.prior, periods.proposed]
                  .sort((a, b) => a.header.localeCompare(b.header))
                  .map((k) => (
                    <option key={k.header} value={k.header}>
                      {k.header[0]} · {k.title}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              Re-enter the value at {periods.focus.site.address}
              <input
                className="input"
                data-testid="period-site"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Whole USD for this term"
                disabled={!column}
                value={location}
                onChange={(e) => {
                  enterLocation(e.target.value)
                  fail('')
                }}
              />
            </label>
          </div>
        )}
        <div className="proof-grid">
          {activeFiles(s)
            .filter((f) => f.application || f.sheet)
            .map((f) => (
              <FilePick file={f} key={f.id} />
            ))}
        </div>
        <label className="field">
          Re-enter total insured value in USD
          <input
            autoComplete="off"
            inputMode="numeric"
            className="input"
            placeholder="Whole dollars"
            data-testid="verify-amount"
            aria-invalid={error === AMOUNT_MISMATCH}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
              if (error === AMOUNT_MISMATCH) fail('')
            }}
          />
          <small>Use the original forms. The system checks your entry against both sources.</small>
        </label>
        {!!residual.length && (
          <section className="unread-mail" data-testid="unread-mail">
            <h3>Read the wording the desk couldn’t verify</h3>
            <p>
              Check each line against the filed documents. If it changes the risk or permission to proceed,
              flag the instruction first.
            </p>
            {residual.map(({ ref, text }) => (
              <div className="unread-line" key={ref.field}>
                <label>
                  <input
                    type="checkbox"
                    data-ack={ref.field}
                    checked={acknowledged.includes(ref.field)}
                    onChange={(e) =>
                      acknowledge(
                        e.target.checked
                          ? acknowledged.concat(ref.field)
                          : acknowledged.filter((x) => x !== ref.field),
                      )
                    }
                  />
                  {text}
                </label>
                <SourceLink refTo={ref} label={'Read original · ' + ref.field} />
              </div>
            ))}
            <label className="field">
              Why do the filed terms still apply?
              <textarea
                className="input"
                data-testid="reading-reason"
                rows={3}
                value={why}
                maxLength={900}
                placeholder="Explain the checked wording for the underwriter."
                onChange={(e) => explain(e.target.value)}
              />
            </label>
            <button className="link flag-link" onClick={() => open('flag')}>
              <Flag />
              Flag a concern instead
            </button>
          </section>
        )}
        <LinePick value={line} set={pick} />
        <label className="field">
          What did the broker request?
          <select
            className="input"
            value={reading}
            onChange={(e) => setReading(e.target.value)}
            data-testid="instruction"
          >
            <option value="">Select your reading</option>
            <option value="same">Use the current schedule as filed or corrected</option>
            <option value="other">No new property instruction</option>
          </select>
        </label>
        <button className="link flag-link" onClick={() => open('flag')}>
          <Flag />
          Something looks wrong? Flag the instruction
        </button>
        <HandoffSources state={reader} reset={() => confirm(false)} />
        <label className="field">
          Prepared note for {PEOPLE.underwriter.name} · editable
          <textarea
            className="input"
            maxLength={1500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Summarize any corrections, claims or guide exceptions."
          />
        </label>
        <Approval value={approve} set={confirm}>
          I verified the insured value, the latest broker instructions and the supporting documents. Send to{' '}
          {PEOPLE.underwriter.name} for a human decision.
        </Approval>
      </div>
      <Footer>
        <button
          className="btn primary"
          data-testid="handoff"
          disabled={busy || !valid || !ready || !checkedMail || !approve || !line || !reading}
          onClick={() =>
            void run(
              {
                op: 'act',
                action: {
                  type: 'handoff',
                  ...(reader.evidence ? { evidence: reader.evidence } : {}),
                  value,
                  line,
                  note,
                  reading,
                  approve,
                  ...periodCheck,
                  ...mailReview,
                },
              },
              'Verified and assigned to ' + PEOPLE.underwriter.name + '.',
            )
          }
        >
          <FileCheck2 />
          Hand off to underwriting
        </button>
      </Footer>
    </Modal>
  )
}
export function Manual() {
  const { s, run, busy } = useWorkspace()
  const [approve, confirm] = useState(false)
  const [reason, set] = useReviewedField('', confirm)
  return (
    <Modal title="Request manual review" subtitle={s.analysis.insured}>
      <div className="modal-body scroll stack">
        <Hint tone="amber">
          The file will go to {PEOPLE.underwriter.name} with its open checks intact. This is a request for
          help. It never counts as a verified handoff or a decision.
        </Hint>
        <ul>
          {s.analysis.problems.map((p, i) => (
            <li key={i}>{p.title}</li>
          ))}
        </ul>
        <Reason
          label="What should the underwriter inspect?"
          value={reason}
          set={set}
          placeholder="Identify the unsupported document, missing rule or disputed information."
        />
        <Approval value={approve} set={confirm}>
          I have identified the unresolved evidence and want a manual check.
        </Approval>
      </div>
      <Footer>
        <button
          className="btn primary"
          disabled={busy || !approve || reason.trim().length < 12}
          onClick={() =>
            void run(
              { op: 'act', action: { type: 'manual', reason, approve } },
              'Assigned for a manual check. Decisions remain blocked.',
            )
          }
        >
          Request review
        </button>
      </Footer>
    </Modal>
  )
}
function SecondReading({ target }: { target: NonNullable<ReturnType<typeof specialistTargets>> }) {
  const { run, busy, s } = useWorkspace()
  const [approved, confirm] = useState(false)
  const [reason, set] = useReviewedField('', confirm)
  const [choice, pick] = useReviewedField('', confirm)
  const [line, select] = useReviewedField(target.refs.length === 1 ? target.refs[0].field : '', confirm)
  const read = target.kind === 'reading'
  const canFlag = target.refs.some((r) => r.field === line)
  const action =
    choice === 'return'
      ? { type: 'return', reason }
      : choice === 'interpret'
        ? { type: 'interpret', kind: target.kind, line, reason, approve: approved }
        : { type: 'flag', kind: choice, line, reason, approve: approved }
  return (
    <Modal
      title={read ? 'Second reading' : 'Review occupancy disclosure'}
      subtitle={s.analysis.insured + ' · No decision authority at this stage'}
      wide="large"
    >
      <div className="modal-body scroll stack">
        <Hint tone="amber">
          {read
            ? 'Select the line you checked. Mark it administrative only if it changes no instruction, risk, coverage or permission. Other flagged lines stay open.'
            : 'Confirm the exposure in the written reply. It will remain visible as an exception. A human referral and senior review are still required.'}
        </Hint>
        {target.refs.map((r) => (
          <div className="reading-line" key={r.field}>
            <label className="checkbox">
              <input
                type="radio"
                name="check-line"
                checked={line === r.field}
                onChange={() => {
                  select(r.field)
                  pick('')
                }}
              />
              <span>{s.messages.flatMap(lines).find((l) => l.id === r.field)?.text}</span>
            </label>
            <SourceLink refTo={r} label={'Original · ' + r.field} />
          </div>
        ))}
        <label className="field">
          Your finding
          <select
            className="input"
            data-testid="finding"
            value={choice}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">Choose after reading</option>
            <option value="interpret">
              {read
                ? 'Administrative only · no change to the risk or permissions'
                : 'Keep as an occupancy exception for senior review'}
            </option>
            {read && canFlag && (
              <>
                <option value="clarify">Ask the broker to clarify before handoff</option>
                <option value="hold">Pause work and block broker contact</option>
              </>
            )}
            <option value="return">Still unresolved · return for more evidence</option>
          </select>
        </label>
        <Reason
          label="What did the broker mean?"
          value={reason}
          set={set}
          placeholder="Cite the wording and explain its effect on this risk."
        />
        <Approval value={approved} set={confirm}>
          I checked the selected wording against the original correspondence. No decision will be recorded.
        </Approval>
      </div>
      <Footer>
        <button
          className="btn primary"
          data-testid="save-finding"
          disabled={
            busy || !approved || !choice || reason.trim().length < 12 || (!line && choice !== 'return')
          }
          onClick={() => void run({ op: 'act', action }, 'Findings returned to the assistant.')}
        >
          Save finding & return
        </button>
      </Footer>
    </Modal>
  )
}
export function Return() {
  const { run, busy, s } = useWorkspace()
  const [reason, set] = useState('')
  const target = s.stage === 'manual' ? specialistTargets(s) : null
  if (target) return <SecondReading target={target} />
  return (
    <Modal
      title="Return to the assistant"
      subtitle={
        s.stage === 'manual'
          ? 'Record your findings and the next check.'
          : 'This withdraws the current handoff.'
      }
    >
      <div className="modal-body scroll">
        <Reason
          value={reason}
          set={set}
          label="What needs another check?"
          placeholder="Describe the evidence or correction the assistant needs."
        />
      </div>
      <Footer>
        <button
          className="btn primary"
          disabled={busy || reason.trim().length < 12}
          onClick={() =>
            void run(
              { op: 'act', action: { type: 'return', reason } },
              'Returned to the assistant for review.',
            )
          }
        >
          <FileClock />
          Return file
        </button>
      </Footer>
    </Modal>
  )
}

export function DecisionPanel({ inline = false }: { inline?: boolean } = {}) {
  const { s, data, run, busy, open } = useWorkspace()
  const role = data.role as Writer,
    actor = PEOPLE[role]
  const target = availableTarget(s)
  const amount = s.verification!.value
  const limit = role === 'underwriter' ? GUIDE.underwriter : role === 'senior' ? GUIDE.senior : Infinity
  const special = s.analysis.exceptions.length > 0
  const mustRefer = special && s.stage !== 'referred'
  const [approve, confirm] = useState(false)
  const [action, pick] = useReviewedField<Decision | null>(null, confirm)
  const [reason, explain] = useReviewedField('', confirm)
  const [exception, setException] = useReviewedField('', confirm)
  const [cited, setCited] = useReviewedField<string[]>([], confirm)
  const scanning = hasScans(s)
  const [check, updateCheck] = useReviewedField('', confirm)
  const scanCheck = Number(check.trim().replace(/^\$/, '').replaceAll(',', ''))
  const validCheck =
    !scanning ||
    (/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(check.trim()) && Number.isSafeInteger(scanCheck) && scanCheck > 0)
  const options = [
    {
      id: 'quote',
      text: 'Approve quote',
      disabled: mustRefer || amount > limit,
      sub:
        amount > limit
          ? 'Over your ' + usd(limit) + ' limit'
          : mustRefer
            ? 'Refer exception first'
            : 'Record approval to quote',
    },
    {
      id: 'decline',
      text: 'Decline',
      disabled: mustRefer,
      sub: mustRefer ? 'Refer exception first' : 'Explain the decline',
    },
    ...(target ? [{ id: 'refer', text: 'Refer', disabled: false, sub: 'To ' + PEOPLE[target].name }] : []),
  ] as const
  const needApproval = special && action === 'quote'
  const verb =
    action === 'refer'
      ? 'Refer to ' + PEOPLE[target!].name
      : action === 'quote'
        ? 'Approve quote'
        : action === 'decline'
          ? 'Record decline'
          : 'Record decision'
  const save = () =>
    void run(
      {
        op: 'act',
        action: {
          type: 'decision',
          action,
          approve,
          reason,
          ...(action === 'refer' ? { to: target } : {}),
          ...(scanning ? { scanCheck } : {}),
          ...(needApproval ? { exceptionApproval: exception } : {}),
          ...(cited.length ? { cite: { basis: s.verification!.basis, ids: cited } } : {}),
        },
      },
      action === 'refer'
        ? 'Referred to ' + PEOPLE[target!].name + '.'
        : 'Decision saved to the simulated policy system.',
    )
  const controls = (
    <>
      <div className="decision-options">
        {options.map((x) => (
          <button
            key={x.id}
            data-decision={x.id}
            className={action === x.id ? 'selected' : ''}
            disabled={x.disabled || busy}
            onClick={() => pick(x.id as Decision)}
          >
            <b>{x.text}</b>
            <small>{x.sub}</small>
          </button>
        ))}
      </div>
      {needApproval && (
        <Reason
          label="Explicit guide exception approval"
          value={exception}
          set={setException}
          placeholder="Explain why you accept this exception within your authority."
        />
      )}
      {scanning && (
        <div className="stack tight independent-scan">
          <Hint tone="amber">
            The assistant read a scan. Check the original rows and independently confirm the insured value.
          </Hint>
          <ValueProof fold />
          <label className="field">
            Insured value on the scans (USD)
            <input
              className="input"
              autoComplete="off"
              inputMode="numeric"
              data-testid="scan-check"
              value={check}
              onChange={(e) => updateCheck(e.target.value)}
              placeholder="Whole dollars"
            />
          </label>
        </div>
      )}
      <Reason
        label="Decision rationale"
        value={reason}
        set={explain}
        placeholder="Describe the facts and judgment behind your decision."
      />
      <CiteEvidence value={cited} set={setCited} />
      <Approval value={approve} set={confirm}>
        I am acting as {actor.name}. I have reviewed the sources and take responsibility for this{' '}
        {action === 'refer' ? 'referral' : 'decision'}.
      </Approval>
      <button className="link" disabled={busy} onClick={() => open('return')}>
        <FileClock />
        Return to assistant for another check
      </button>
    </>
  )
  const saveButton = (
    <button
      className="btn primary"
      data-testid="save-decision"
      disabled={
        busy ||
        !approve ||
        !action ||
        !validCheck ||
        reason.trim().length < 12 ||
        (needApproval && exception.trim().length < 12)
      }
      onClick={save}
    >
      {verb}
    </button>
  )
  if (inline)
    return (
      <section
        className="card task-card writer-task"
        data-current-task="decision"
        data-unsaved={!!(action || reason || exception || check || cited.length)}
      >
        <header>
          <Scale />
          <h2>Your decision</h2>
          <span>{actor.short}</span>
        </header>
        <div className="task-body">
          {controls}
          {saveButton}
          <small className="local-only">Recorded in the simulated policy system</small>
        </div>
      </section>
    )
  return (
    <Modal title="Record decision" subtitle={actor.name + ' · ' + actor.title} wide="large">
      <div className="modal-body scroll stack">
        <div className="decision-amount">
          <div>
            <small>Verified insured value</small>
            <b>{usd(amount)}</b>
          </div>
          <div>
            <small>Your quote authority</small>
            <b>{limit === Infinity ? 'Chief authority' : usd(limit)}</b>
          </div>
        </div>
        <Hint tone={mustRefer || amount > limit ? 'amber' : 'blue'}>
          {s.stage === 'referred'
            ? 'Referred by ' + PEOPLE[s.decisions.at(-1)!.by].name + '. ' + s.decisions.at(-1)!.reason
            : s.analysis.recommendation}
          {special && s.analysis.exceptions.map((p, i) => <p key={i}>{p.detail}</p>)}
        </Hint>
        <div className="source-row">
          {activeFiles(s).map((f) => (
            <SourceLink key={f.id} refTo={source(f, mainField(f))} label={DOC_TYPES[f.kind]} />
          ))}
        </div>
        <DecisionBrief compact />
        {controls}
      </div>
      <Footer>{saveButton}</Footer>
    </Modal>
  )
}
