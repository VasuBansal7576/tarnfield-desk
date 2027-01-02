'use client'
import { runtime } from './runtime'

import { useEffect, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  FileCheck2,
  Folders,
  Inbox,
  LockKeyhole,
  MailCheck,
  MessageSquareText,
  Reply,
  ShieldCheck,
  Send,
  Scale,
  ChevronRight,
  Clock3,
  FileClock,
  DoorOpen,
  ScanLine,
} from 'lucide-react'
import { current, PEOPLE, DOC_TYPES, usd, lines, type Role } from '../domain/model'
import { brokerPlan } from '../domain/requests'
import { notificationText, pendingNotice, settled } from '../domain/delivery'
import { serviceClock } from '../domain/service'
import { reviewUrl, type ReviewPlan } from '../domain/review'
import { repliesFor } from '../content/catalog'
import { scanCandidates } from '../domain/scan'
import { scopeGate } from '../domain/scope'
import { ValueProof } from './Proof'
import { Draft, DecisionPanel, useReviewedField, Approval } from './Actions'
import {
  useWorkspace,
  type Panel,
  Avatar,
  SourceLink,
  fmtTime,
  timestamp,
  Modal,
  Footer,
  nextMove,
  isClosed,
} from './shared'

export function roleLink(actor: Role, id: string) {
  return (runtime.offline ? '?' : '/?') + new URLSearchParams({ case: id, seat: actor })
}

export function useReplacement() {
  const { s, seat, data } = useWorkspace()
  const revision = s.rev,
    id = s.id
  const [record, set] = useState<{ id: string; revision: number; plan: ReviewPlan | null } | null>(null)
  const applicable =
    data.role === 'assistant' &&
    s.stage === 'review' &&
    s.analysis.problems.some((p) => p.code === 'versions')
  useEffect(() => {
    if (!applicable) return
    const controller = new AbortController()
    runtime
      .request(reviewUrl(id, revision, seat), { signal: controller.signal, cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) return
        const response = (await r.json()) as { plan: ReviewPlan | null }
        if (!controller.signal.aborted) set({ id, revision, plan: response.plan })
      })
      .catch(() => {
        /* Full version comparison remains available if the shortcut cannot be prepared. */
      })
    return () => controller.abort()
  }, [revision, id, seat, applicable])
  return applicable && record?.id === id && record.revision === revision ? record.plan : null
}

export function CaseProgress() {
  const { s, open, page, now } = useWorkspace()
  const clock = serviceClock(s, now)
  const response = clock.answer
  const label =
    response != null
      ? (clock.result === 'sameDay' ? 'Same day' : clock.result === 'late' ? 'Answered late' : 'Answered') +
        ' · ' +
        fmtTime(response)
      : clock.paused
        ? 'Contact paused'
        : clock.currentFit && clock.result === 'due'
          ? 'Answer due today'
          : clock.currentFit && clock.result === 'overdue'
            ? 'Answer overdue'
            : clock.request != null
              ? 'Requested · ' + fmtTime(clock.request)
              : 'Checks open'
  const current = settled(s) ? 4 : pendingNotice(s) ? 3 : s.verification || s.stage === 'manual' ? 2 : 1
  const stops = [
    'Received',
    'Assistant review',
    s.stage === 'referred' ? 'Referred' : 'Underwriting',
    'Broker response',
  ]
  return (
    <div className="progress-line" aria-label="Review progress">
      {stops.map((text, i) => (
        <span key={i} className={i === current ? 'current' : i < current ? 'complete' : ''}>
          <i>{i < current ? <Check /> : i + 1}</i>
          {text}
          {i < 3 && <ChevronRight />}
        </span>
      ))}
      <button
        onClick={() =>
          response != null || (clock.request != null && !clock.currentFit) ? page('mail') : open('priority')
        }
        className={response != null ? 'answered' : clock.currentFit ? 'answer-due' : ''}
        title={
          response != null
            ? 'Decision message · ' + timestamp(response)
            : clock.start != null
              ? 'First complete packet · ' +
                timestamp(clock.start) +
                '. Requests and internal actions do not count as answers.'
              : 'The first complete packet starts the response clock.'
        }
      >
        {response != null ? <MailCheck /> : <Clock3 />}
        {label}
      </button>
    </div>
  )
}

export function StatementReview() {
  const { s, open } = useWorkspace()
  const records = (s.analysis.statements ?? []).filter((f) => !f.resolvedBy)
  if (!records.length) return null
  const material = records.some((r) => r.code === 'broker_construction' || r.code === 'broker_state')
  const total = current(s, 'application')?.application?.value
  const same =
    material &&
    total &&
    total === current(s, 'schedule')?.sheet?.total &&
    !s.analysis.problems.some((p) => p.group === 'value')
  const withdrawn = records.some((r) => s.messages[r.turn - 1].withdrewHandoff)
  return (
    <section className="card statements" data-testid="statement-card">
      <div className="statement-intro">
        <div className="kicker">
          <LockKeyhole />
          {withdrawn ? 'Handoff withdrawn' : 'Check broker instructions'}
        </div>
        <h2>
          {same
            ? 'The total still matches. The risk changed.'
            : records.length > 1
              ? records.length + ' details need confirmation'
              : records[0].title}
        </h2>
        {same ? (
          <p>
            The forms agree on <b>{usd(total)}</b>. Confirm the changed details before relying on that figure.
          </p>
        ) : (
          <p>{records[0].detail}</p>
        )}
      </div>
      <div className="statements-grid">
        <div>
          <b>Check</b>
          <b>On file</b>
          <b>Broker message</b>
        </div>
        {records.map((record) => (
          <div key={record.key}>
            <strong>
              {(
                {
                  broker_gl: 'GL per occurrence',
                  broker_aggregate: 'GL aggregate',
                  broker_loss: 'Claims history',
                  broker_state: 'Location state',
                  broker_construction: 'Construction',
                  broker_total: 'Property value',
                  broker_basis: 'Property value',
                } as Record<string, string>
              )[record.code] ?? record.title}
            </strong>
            <SourceLink refTo={record.refs[1]}>{record.filed}</SourceLink>
            <SourceLink refTo={record.refs[0]}>{record.stated}</SourceLink>
          </div>
        ))}
      </div>
      <div className="broker-snippet">
        {[...new Set(records.map((r) => r.line))].map((id) => {
          const f = records.find((r) => r.line === id)!
          return (
            <p key={id}>
              <SourceLink refTo={f.refs[0]}>{id}</SourceLink> “
              {lines(s.messages[f.turn - 1]).find((x) => x.id === id)?.text}”
            </p>
          )
        })}
      </div>
      {material && (
        <footer>
          <ShieldCheck />
          <div>
            <h3>Check the guide again</h3>Construction and state affect eligibility independently of the
            insured value.{' '}
            <button className="link" onClick={() => open('appetite')}>
              View guide
            </button>
          </div>
        </footer>
      )}
    </section>
  )
}

export function ProposedChanges({ plan }: { plan: ReviewPlan }) {
  const { s, open } = useWorkspace()
  const m = s.messages.at(-1)!
  return (
    <section className="card change-sheet" data-testid="plan-table">
      <div className="statement-intro">
        <div className="kicker">
          <FileClock /> Awaiting your review
        </div>
        <h2>{plan.pairs.length === 1 ? 'A replacement is ready to check' : 'Check the revised forms'}</h2>
        <div className="byline">
          {m.from} · {fmtTime(m.receivedAt ?? s.updated)} ET
        </div>
        <p>
          “{plan.line.text}”{' '}
          <SourceLink refTo={{ file: 'mail-' + m.number, field: plan.line.id }}>{plan.line.id}</SourceLink>
        </p>
      </div>
      <div className="statements-grid">
        <div>
          <b>Changed field</b>
          <b>Earlier</b>
          <b>Proposed</b>
        </div>
        {plan.changes.map((c, i) => (
          <div key={i}>
            <strong>{c.label}</strong>
            {c.values.map((v, j) => (
              <SourceLink key={j} refTo={v.source}>
                {v.text}
              </SourceLink>
            ))}
            {c.values.length === 1 && <span>Check file</span>}
          </div>
        ))}
      </div>
      <ValueProof plan={plan} />
      <div className="routing-preview">
        <div>
          <span>Property total</span>
          <strong>{usd(plan.amount)}</strong>
          <small>{plan.locations} locations</small>
        </div>
        <div>
          <span>GL per occurrence</span>
          <strong>{plan.gl ? usd(plan.gl) : '—'}</strong>
          <small>Separate from property</small>
        </div>
      </div>
      <footer>
        <Scale />
        <div>
          <b>
            {plan.exceptions.length ? 'Human referral required' : PEOPLE[plan.minimum].title + ' authority'}
          </b>
          <p>{plan.exceptions.join(' ') || plan.recommendation}</p>
        </div>
      </footer>
      <button className="link full-comparison" onClick={() => open('versions')}>
        Compare all versions or save files only <ArrowRight />
      </button>
    </section>
  )
}

function ReviewTogether({ plan }: { plan: ReviewPlan }) {
  const { s, busy, run } = useWorkspace()
  const [approved, approve] = useState(false)
  const [picked, set] = useReviewedField<string[]>([], approve)
  const [amount, enter] = useReviewedField('', approve)
  const [note, edit] = useReviewedField(plan.note, approve)
  const [reason, explain] = useReviewedField(plan.reason, approve)
  const value = Number(amount.trim().replace(/^\$/, '').replaceAll(',', ''))
  const valid =
    /^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(amount.trim()) && Number.isSafeInteger(value) && value > 0
  const all = picked.length === plan.pairs.length
  return (
    <section
      className="card task-card"
      data-current-task="versions"
      data-unsaved={!!(picked.length || approved || amount || note !== plan.note || reason !== plan.reason)}
      data-testid="review-together"
    >
      <header>
        <FileCheck2 />
        <h2>Verify & hand off</h2>
      </header>
      <div className="task-body">
        <div className="pair-list">
          {plan.pairs.map((pair) => {
            const file = s.files.find((x) => x.id === pair.current)!
            const old = s.files.find((x) => x.id === pair.old)!
            return (
              <div key={pair.old}>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    data-replace={file.kind}
                    checked={picked.includes(pair.old)}
                    onChange={(e) =>
                      set(e.target.checked ? [...picked, pair.old] : picked.filter((id) => id !== pair.old))
                    }
                  />
                  Use the revised {DOC_TYPES[file.kind].toLowerCase()}
                </label>
                <div>
                  <SourceLink
                    refTo={{ file: old.id, field: old.sheet?.totalRef ?? (old.history ? 'issued' : 'value') }}
                  >
                    Message {old.mail}
                  </SourceLink>
                  <ArrowRight />
                  <SourceLink
                    refTo={{
                      file: file.id,
                      field: file.sheet?.totalRef ?? (file.history ? 'issued' : 'value'),
                    }}
                  >
                    Message {file.mail}
                  </SourceLink>
                </div>
              </div>
            )
          })}
        </div>
        <label className="field">
          Re-enter total insured value in USD
          <input
            autoComplete="off"
            data-testid="total-again"
            className="input"
            inputMode="numeric"
            value={amount}
            onChange={(e) => enter(e.target.value)}
            placeholder="Whole dollars"
          />
        </label>
        <details className="check-note">
          <summary>Review note & version history</summary>
          <label className="field">
            Why these versions?
            <textarea
              className="input"
              value={reason}
              maxLength={1500}
              rows={3}
              onChange={(e) => explain(e.target.value)}
            />
          </label>
          <label className="field">
            Note to James
            <textarea
              className="input"
              value={note}
              maxLength={1500}
              rows={4}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
        </details>
        <Approval value={approved} set={approve}>
          I verified the replacements and total against the originals and broker instruction {plan.line.id}.
          {plan.scope ? ' This resolves the earlier instruction.' : ''}
        </Approval>
        <button
          data-testid="verify-together"
          className="btn primary"
          disabled={busy || !approved || !valid || !all || reason.trim().length < 12}
          onClick={() =>
            void run(
              {
                op: 'review',
                confirmation: {
                  basis: plan.basis,
                  pairs: plan.pairs,
                  line: plan.line.id,
                  reason,
                  note,
                  value,
                  scope: plan.scope,
                  approve: approved,
                },
              },
              'Verified forms and handed off to James. Original files retained.',
            )
          }
        >
          Hand off to James <ArrowRight />
        </button>
        <small className="local-only">Only an underwriter can decide.</small>
      </div>
    </section>
  )
}

export function ResponseEditor({ inline = false }: { inline?: boolean } = {}) {
  const { s, run, busy } = useWorkspace()
  const [approve, confirm] = useState(false)
  const [note, edit] = useReviewedField('', confirm)
  const last = s.decisions.at(-1)!
  const decline = last.action === 'decline'
  const ok = approve && !busy && (!decline || note.trim().length >= 12)
  const body = (
    <>
      <div className="address-line">
        <span>To</span>
        <b>{s.messages[0].from}</b>
        <small>{s.messages[0].sender}</small>
      </div>
      <label className="field">
        {decline ? 'Broker-facing explanation' : 'Add a note, if needed'}
        <textarea
          className="input"
          rows={2}
          maxLength={950}
          value={note}
          onChange={(e) => edit(e.target.value)}
          placeholder={decline ? 'Explain the decline. Internal notes stay private.' : 'Optional next steps'}
        />
      </label>
      <div className="notice-text pre-line">{notificationText(s, note)}</div>
      <Approval value={approve} set={confirm}>
        I approve this message for the simulated broker. No coverage is bound.
      </Approval>
    </>
  )
  const save = (
    <button
      className="btn primary"
      disabled={!ok}
      data-testid="notify"
      onClick={() =>
        void run(
          { op: 'act', action: { type: 'notify', receipt: last.receipt, approve, note } },
          'Response saved in the simulated outbox.',
        )
      }
    >
      <Send />
      Record response
    </button>
  )
  if (!inline)
    return (
      <Modal title="Review broker response" subtitle="Local simulation only">
        <div className="modal-body scroll stack">{body}</div>
        <Footer>{save}</Footer>
      </Modal>
    )
  return (
    <section className="card task-card" data-current-task="notify" data-unsaved={!!(approve || note)}>
      <header>
        <MailCheck />
        <h2>Reply to the broker</h2>
      </header>
      <div className="task-body">
        {body}
        {save}
      </div>
    </section>
  )
}

function NextReviewer() {
  const { s, run, busy, open, data, go } = useWorkspace()
  const person = PEOPLE[s.owner]
  return (
    <section className="card task-card transfer">
      <header>
        <DoorOpen />
        <h2>Assigned reviewer</h2>
      </header>
      <div className="task-body">
        <div className="by-person">
          <Avatar role={s.owner} />
          <div>
            <strong>{person.name}</strong>
            <span>{person.title}</span>
          </div>
        </div>
        <p>
          {pendingNotice(s)
            ? 'The decision is recorded. The response needs the reviewer’s approval.'
            : s.verification
              ? 'The policy system has a verified draft. The reviewer must decide what happens next.'
              : 'The next action belongs to this reviewer.'}
        </p>
        <button
          className="btn primary"
          data-testid="follow-owner"
          disabled={busy}
          onClick={() => void run({ op: 'role', target: s.owner }, 'Reviewing as ' + person.name + '.')}
        >
          Continue as {person.name.split(' ')[0]} <ArrowRight />
        </button>
        <a
          target="_blank"
          rel="noopener"
          href={roleLink(s.owner, s.id)}
          className="btn"
          data-testid="open-other"
        >
          Open their desk in a new tab <ArrowUpRight />
        </a>
        {s.verification && (
          <button className="link" onClick={() => go('records')}>
            View policy entry <ArrowRight />
          </button>
        )}
        {data.role === 'assistant' && (
          <button className="link" onClick={() => open('reply')}>
            <Inbox />
            Add a late broker reply
          </button>
        )}
      </div>
    </section>
  )
}

function PracticeReply() {
  const { s, open, busy, run, now } = useWorkspace()
  const choices = repliesFor(s.messages.at(-1)!.sample)
  const plan = brokerPlan(s, now)
  return (
    <section className="card task-card reply-card">
      <header>
        <Reply />
        <h2>Broker reply</h2>
        <span>Simulated</span>
      </header>
      <div className="task-body">
        <p>
          {plan.paused
            ? 'Only a later, explicit written release can lift a pause.'
            : plan.promised
              ? 'The broker promised a document. The next reminder will wait.'
              : 'Choose a possible reply or bring your own message.'}
        </p>
        {choices.map((x) => (
          <button
            className="reply-choice"
            disabled={busy}
            key={x.key}
            data-branch={x.key}
            onClick={() =>
              void run(
                { op: 'reply', input: { sample: x.key } },
                'Broker reply added. Evidence checked again.',
              )
            }
          >
            <MessageSquareText />
            {x.label}
            <ChevronRight />
          </button>
        ))}
        <button className="btn" onClick={() => open('reply')}>
          <Inbox />
          Type or upload a reply
        </button>
      </div>
    </section>
  )
}
function CompleteCard() {
  const { s, open, page } = useWorkspace()
  return (
    <section className="card task-card end-card">
      <header>
        <CheckCircle2 />
        <h2>Response recorded</h2>
      </header>
      <div className="task-body">
        <p>
          Approved by {PEOPLE[s.owner].name} for {s.notification!.to}.
        </p>
        <small>{timestamp(s.notification!.time)}</small>
        <button className="btn" onClick={() => page('mail')}>
          <MailCheck />
          Read simulated response
        </button>
        <button className="btn" onClick={() => open('receipt')}>
          <ShieldCheck />
          Inspect policy record
        </button>
        <button className="link" onClick={() => page('history')}>
          Review audit history <ArrowRight />
        </button>
      </div>
    </section>
  )
}
export function Workbench({ plan }: { plan: ReviewPlan | null }) {
  const { s, data, now, open } = useWorkspace()
  if (data.role === 'auditor') return null
  if (settled(s)) return s.notification ? <CompleteCard /> : null
  if (s.owner !== data.role) return <NextReviewer />
  if (pendingNotice(s)) return <ResponseEditor inline />
  const action = nextMove(s, data.role, now)
  if (action.key === 'manual' && scanCandidates(s).length && !brokerPlan(s, now).paused)
    return (
      <section className="card task-card" data-current-task="scan">
        <header>
          <ScanLine />
          <h2>Check two scanned PDFs</h2>
        </header>
        <div className="task-body">
          <p>
            Read four pages on this device. Compare each page with the proposed fields before using them. A
            second reviewer checks the insured value.
          </p>
          <button className="btn primary" data-testid="open-scan" onClick={() => open('scan')}>
            <ScanLine />
            Read scans locally
          </button>
          <button className="link" onClick={() => open('manual')}>
            Request manual review instead
          </button>
        </div>
      </section>
    )
  if (action.key === 'decision') return <DecisionPanel inline />
  if (action.key === 'draft' && brokerPlan(s, now).toAsk.length) return <Draft inline />
  if (action.key === 'versions' && plan) return <ReviewTogether plan={plan} />
  if (action.key === 'reply') return <PracticeReply />
  if (isClosed(s)) return null
  const explain =
    action.key === 'versions'
      ? 'Compare the earlier files with what the broker sent. Keep prior copies for audit.'
      : action.key === 'handoff'
        ? 'Re-enter the insured value and confirm the evidence. The verified details populate the policy draft.'
        : action.key === 'scope'
          ? scopeGate(s).reason || 'Compare the broker’s instructions with the selected forms.'
          : s.analysis.recommendation
  return (
    <section className="card task-card">
      <header>
        <Folders />
        <h2>Next step</h2>
      </header>
      <div className="task-body">
        <p>{explain}</p>
        <button className="btn primary" onClick={() => open(action.key as Panel)}>
          {action.label}
          <ArrowRight />
        </button>
      </div>
    </section>
  )
}
