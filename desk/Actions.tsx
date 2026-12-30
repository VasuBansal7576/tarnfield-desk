'use client'
import { useState, type ReactNode } from 'react'
import { ArrowRight, ScanSearch, FileCheck2, FileClock, Save, Send } from 'lucide-react'
import {
  PEOPLE,
  AMOUNT_MISMATCH,
  GUIDE,
  INTENTS,
  DOC_TYPES,
  current,
  activeFiles,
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
import { supportingLines, exclusionOffer, reviewedSheet } from '../domain/scope'

// An attestation applies to the exact fields the person reviewed. Editing any
// of them, even changing a selection back, requires another confirmation.
function useReviewedField<T>(initial: T, confirm: (approved: boolean) => void) {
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
function Approval({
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
export function Draft() {
  const { s, run, busy } = useWorkspace()
  const [approve, confirm] = useState(false)
  const [body, edit] = useReviewedField(s.draft ?? s.analysis.draft, confirm)
  const valid = body.trim().length >= 20
  return (
    <Modal title="Request clarification" subtitle="Assistant review · simulated broker email" wide="large">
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
        <label className="field">
          Message
          <textarea
            rows={12}
            maxLength={4000}
            className="input draft-text"
            autoComplete="off"
            value={body}
            onChange={(e) => edit(e.target.value)}
            placeholder="Tell the broker what needs clarification."
          />
        </label>
        <div className="source-row">
          {s.analysis.problems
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
          onClick={() => void run({ op: 'act', action: { type: 'draft', body } }, 'Draft saved to Messages.')}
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
              { op: 'act', action: { type: 'send', body, approve } },
              'Request recorded. Waiting for the simulated broker.',
            )
          }
        >
          <Send />
          Send request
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
function LinePick({ value, set }: { value: string; set: (line: string) => void }) {
  const { s, inspect } = useWorkspace()
  const m = s.messages.at(-1)!
  const candidates = supportingLines(m).filter(
    (t) => t.text !== current(s, 'application')?.application?.broker,
  )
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
          <span>{t.text}</span>
        </label>
      ))}
      {!candidates.length && <Hint tone="amber">Request a written clarification before handoff.</Hint>}
    </div>
  )
}
export function Scope() {
  const { s, run, busy, open } = useWorkspace()
  const [approve, confirm] = useState(false)
  const [line, pick] = useReviewedField('', confirm)
  const [reason, explain] = useReviewedField('', confirm)
  const [exclude, setExclude] = useReviewedField(false, confirm)
  const offer = exclusionOffer(s)
  const m = s.messages.at(-1)!
  return (
    <Modal
      title="Review broker instructions"
      subtitle="A person must resolve any change or uncertainty."
      wide="large"
    >
      <div className="modal-body scroll stack">
        <Hint tone="amber">
          Only confirm when the current documents reflect the requested property coverage. If scope or values
          have changed, obtain corrected files first.
        </Hint>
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
        <LinePick value={line} set={pick} />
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
          label="How does the current file reflect these instructions?"
          placeholder="Account for each site, coverage change and any earlier pause."
        />
        <Approval value={approve} set={confirm}>
          I reviewed all {m.number} incoming {m.number === 1 ? 'message' : 'messages'}. The current scope is
          accurate and the broker has released any hold.
        </Approval>
      </div>
      <Footer>
        {s.analysis.draft && (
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
                  type: 'scope',
                  line,
                  approve,
                  reason,
                  ...(offer && exclude ? { exclude: offer.site.id } : {}),
                },
              },
              'Instruction confirmed. File checks rerun.',
            )
          }
        >
          Confirm scope
        </button>
      </Footer>
    </Modal>
  )
}
export function Handoff() {
  const { s, busy, run, error, fail } = useWorkspace()
  const [approve, confirm] = useState(false)
  const [line, pick] = useReviewedField('', confirm)
  const [note, setNote] = useReviewedField('', confirm)
  const [amount, setAmount] = useReviewedField('', confirm)
  const [reading, setReading] = useReviewedField('', confirm)
  const value = Number(amount.trim().replace(/^\$/, '').replaceAll(',', ''))
  const valid =
    /^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(amount.trim()) && Number.isSafeInteger(value) && value > 0
  return (
    <Modal title="Verify & hand off" subtitle={s.analysis.insured + ' · ' + s.id} wide="large">
      <div className="modal-body scroll stack">
        <Hint tone={s.analysis.exceptions.length ? 'amber' : 'blue'}>{s.analysis.recommendation}</Hint>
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
        <label className="field">
          Note for {PEOPLE.underwriter.name}
          <textarea
            className="input"
            maxLength={1500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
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
          disabled={busy || !valid || !approve || !line || !reading}
          onClick={() =>
            void run(
              { op: 'act', action: { type: 'handoff', value, line, note, reading, approve } },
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
export function Return() {
  const { run, busy, s } = useWorkspace()
  const [reason, set] = useState('')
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

export function DecisionPanel() {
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
          ...(needApproval ? { exceptionApproval: exception } : {}),
        },
      },
      action === 'refer'
        ? 'Referred to ' + PEOPLE[target!].name + '.'
        : 'Decision saved to the simulated policy system.',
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
        <Reason
          label="Decision rationale"
          value={reason}
          set={explain}
          placeholder="Describe the facts and judgment behind your decision."
        />
        <Approval value={approve} set={confirm}>
          I am acting as {actor.name}. I have reviewed the sources and take responsibility for this{' '}
          {action === 'refer' ? 'referral' : 'decision'}.
        </Approval>
        <button className="link" disabled={busy} onClick={() => open('return')}>
          <FileClock />
          Return to assistant for another check
        </button>
      </div>
      <Footer>
        <button
          className="btn primary"
          data-testid="save-decision"
          disabled={
            busy ||
            !approve ||
            !action ||
            reason.trim().length < 12 ||
            (needApproval && exception.trim().length < 12)
          }
          onClick={save}
        >
          {verb}
        </button>
      </Footer>
    </Modal>
  )
}
