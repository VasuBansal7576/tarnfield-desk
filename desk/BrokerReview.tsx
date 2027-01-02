'use client'
import {
  ArrowRight,
  AlertTriangle,
  Check,
  Clock3,
  Inbox,
  MailPlus,
  ListChecks,
  Send,
  CircleDashed,
  LockKeyhole,
  AlertCircle,
} from 'lucide-react'
import { current, PEOPLE, usd, writerFor } from '../domain/model'
import { dayLabel, since } from '../domain/clock'
import { brokerPlan } from '../domain/requests'
import { priority } from '../domain/priority'
import { hasOpenHold, scopeGate, unresolved, releaseReview } from '../domain/scope'
import type { ValueNotice } from '../domain/values'
import { useWorkspace, SourceLink, Modal, Hint, fmtDate, isClosed } from './shared'

export function CorrectionCard({ notice: v }: { notice: ValueNotice }) {
  const { s } = useWorkspace()
  const original = s.files.find((f) => f.id === v.source.file)!
  const latest = s.messages[v.turn - 1]
  const diff = v.requested - v.filed
  const grid = current(s, 'schedule')
  const application = current(s, 'application')
  const next = PEOPLE[writerFor(v.proposed)]
  return (
    <section className="card change-review" data-testid="value-correction">
      <header>
        <div className="change-signal">
          <AlertTriangle /> {latest.withdrewHandoff ? 'Handoff withdrawn' : 'Insured value on hold'}
        </div>
        <h2>{v.address ? v.address.split(',')[0] + ' has a new value' : 'The broker revised the total'}</h2>
        <p>
          {usd(Math.abs(diff))} {diff > 0 ? 'more' : 'less'} than filed.{' '}
          {writerFor(v.proposed) !== writerFor(v.previous)
            ? 'This changes who can approve a quote.'
            : 'Both forms must support the new amount.'}
        </p>
      </header>
      <div className="change-proof">
        <SourceLink refTo={v.source} style="money-proof">
          <span>Original schedule</span>
          <b>{usd(v.filed)}</b>
          <small>
            {original.sheet?.title} · {v.source.field}
          </small>
        </SourceLink>
        <ArrowRight />
        <SourceLink refTo={{ file: 'mail-' + v.turn, field: v.line }} style="money-proof">
          <span>Broker correction</span>
          <b>{usd(v.requested)}</b>
          <small>
            Message {v.turn} · {v.line}
          </small>
        </SourceLink>
      </div>
      <div className="broker-snippet">
        <p>“{v.text}”</p>
        <SourceLink
          refTo={{ file: 'mail-' + v.turn, field: v.line }}
          label={latest.from + ' · Read original'}
        />
      </div>
      <footer>
        <div>
          <span>If confirmed</span>
          <strong>{usd(v.proposed)}</strong>
          <small>
            <SourceLink
              refTo={{ file: original.id, field: original.sheet!.totalRef }}
              label={usd(v.previous)}
            />{' '}
            {diff > 0 ? '+' : '−'} {usd(Math.abs(diff))}
          </small>
        </div>
        <div>
          <span>Quote authority</span>
          <b>{next.title}</b>
          <small>
            {v.comparing
              ? 'Check the replacement files'
              : v.needs.length === 2
                ? 'Both corrected forms needed'
                : v.needs[0] === 'application'
                  ? 'Revised application needed'
                  : 'Revised schedule needed'}
          </small>
        </div>
      </footer>
      {!v.comparing && v.needs.length === 1 && application && grid?.sheet && (
        <div className="changed-pair">
          <SourceLink
            refTo={{ file: application.id, field: 'value' }}
            label={'Application ' + usd(application.application?.value)}
          />
          <SourceLink
            refTo={{ file: grid.id, field: grid.sheet.totalRef }}
            label={'Schedule ' + usd(grid.sheet.total)}
          />
        </div>
      )}
    </section>
  )
}
const labels = {
  new: 'New',
  resolved: 'Verified',
  checking: 'Check files',
  promised: 'Promised',
  outstanding: 'Open',
} as const
export function RequestTracker({ thread = false }: { thread?: boolean }) {
  const { s, data, now, open, page } = useWorkspace()
  const plan = brokerPlan(s, now)
  const sent = s.sent.at(-1)
  if (
    (!sent && !plan.rows.some((x) => x.promise)) ||
    !plan.rows.length ||
    (!thread && (s.verification || isClosed(s)))
  )
    return null
  const canAct = data.role === 'assistant' && data.role === s.owner && !isClosed(s)
  const follow = plan.reminder && canAct
  const date = plan.rows
    .filter((x) => x.dueDay)
    .map((x) => x.dueDay!)
    .sort((a, b) => a - b)[0]
  return (
    <section className="card broker-tracker" data-testid="question-tracker">
      <div className="card-title">
        <h2>
          <ListChecks />
          Broker requests
        </h2>
        <span className="check-count">
          {plan.resolved} of {plan.rows.length} verified
        </span>
      </div>
      <p className="request-intro">
        {plan.paused
          ? 'Contact paused. Wait for written permission.'
          : plan.comparing
            ? 'Check the incoming files before following up.'
            : !plan.open
              ? 'All requested items now have supporting evidence.'
              : plan.due
                ? 'Follow-up due. Review the remaining questions before sending.'
                : plan.promised && plan.toAsk.length
                  ? 'A document was promised. The draft covers only the other items.'
                  : plan.promised
                    ? 'A document was promised. No reminder is due yet.'
                    : sent && (plan.waiting || plan.deferred)
                      ? 'Waiting ' + since(sent.time, now) + ' for ' + s.messages[0].from + '.'
                      : 'The reply left some questions open.'}
      </p>
      <div className="tracked-list">
        {plan.rows.map((q) => {
          const Icon =
            q.status === 'resolved'
              ? Check
              : q.status === 'promised'
                ? Clock3
                : q.status === 'checking'
                  ? Inbox
                  : CircleDashed
          return (
            <div className={'tracked-item ' + q.status} key={q.id}>
              <div className="tracked-header">
                <Icon />
                <b>
                  {q.title
                    .replace(/^Missing (.+) history$/, '$1 history')
                    .replace(/ missing at site /i, ' at site ')
                    .replace(/ missing$/i, '')}
                </b>
                <span>{q.due && !plan.paused && !plan.comparing ? 'Due' : labels[q.status]}</span>
              </div>
              {q.promise && <p>“{q.promise}”</p>}
              {q.status !== 'resolved' && q.status !== 'checking' && !q.promise && <p>{q.ask}</p>}
              <div className="question-refs">
                {q.askedAt && <small>Asked {fmtDate(q.askedAt, false)}</small>}
                {q.reply && <SourceLink refTo={q.reply} label={'Reply · ' + q.reply.field} />}
                {q.evidence.map((x, i) => (
                  <SourceLink key={i} refTo={x} />
                ))}
              </div>
            </div>
          )
        })}
      </div>
      {plan.scheduledDraft && plan.reviewDay !== undefined && (
        <details className="future-request" data-testid="future-request">
          <summary>Preview follow-up for {dayLabel(plan.reviewDay)}</summary>
          <p>
            This is a draft. Review becomes available on {dayLabel(plan.reviewDay)} if these items are still
            missing. Nothing sends automatically.
          </p>
          <blockquote>{plan.scheduledDraft}</blockquote>
        </details>
      )}
      <div className="row between wrap tracker-actions">
        {!thread && (
          <button className="link" onClick={() => page('mail')}>
            <Send />
            View correspondence
          </button>
        )}
        {date && !plan.paused && !plan.comparing && (
          <small>
            {plan.due ? 'Due ' : 'Review again '}
            {dayLabel(date)} · 2 weekdays
          </small>
        )}
        {canAct && (
          <button className="link" onClick={() => open('reply')}>
            <MailPlus />
            Add broker reply
          </button>
        )}
        {thread && follow && (
          <button className="link" onClick={() => open('draft')}>
            Review follow-up <ArrowRight />
          </button>
        )}
      </div>
    </section>
  )
}
export function InstructionLock() {
  const { s, open, data } = useWorkspace()
  const flags = unresolved(s)
  const gate = scopeGate(s)
  const hold = hasOpenHold(s)
  if (!flags.length || (!hold && s.analysis.problems.some((p) => p.code === 'broker_value'))) return null
  const manual = flags.findLast((x) => x.reading.version === 'Reviewer flag')
  if (!hold && !manual && (!gate.allowed || s.analysis.problems.some((p) => p.code === 'formula_scope')))
    return null
  const m = flags.filter((x) => x.reading.intent === 'hold').at(-1) ?? flags.at(-1)!
  const release = hold ? releaseReview(s) : undefined
  const choices = release?.choices ?? gate.choices
  const ready = hold ? choices.length > 0 : gate.allowed
  return (
    <section className={'card instruction-lock ' + (ready ? 'reviewable' : 'blocked')}>
      <div className="row">
        {ready ? <AlertCircle /> : <LockKeyhole />}
        <h2>
          {hold
            ? ready
              ? 'Written release needs review'
              : 'Broker paused this file'
            : ready
              ? 'Confirm the corrected instructions'
              : 'Reviewer requested clarification'}
        </h2>
      </div>
      {m.reading.attachment && <p>{m.reading.explanation}</p>}
      {manual && (
        <p>
          <b>Reviewer flag · </b>
          {manual.reading.explanation}
        </p>
      )}
      <p>
        {ready
          ? hold
            ? 'Verify the broker’s permission to resume. Separate document issues will stay open.'
            : 'Review the broker’s written confirmation against the current documents before releasing the file.'
          : gate.reason + (hold ? ' Requests, handoff and quote actions are locked.' : '')}
      </p>
      <div className="source-row">
        {m.reading.attachment && (
          <SourceLink refTo={m.reading.attachment} label="View the pause on the original form" />
        )}
        {m.reading.lines.map((x) => (
          <SourceLink
            key={x}
            refTo={{ file: 'mail-' + m.number, field: x }}
            label={(hold ? 'Pause · ' : 'Instruction · ') + x}
          />
        ))}
        {release?.concern && (
          <SourceLink
            refTo={{ file: 'mail-' + s.messages.length, field: release.concern.id }}
            label={'Check reply · ' + release.concern.id}
          />
        )}
        {ready &&
          choices
            .slice(0, 1)
            .map((x) => (
              <SourceLink
                key={x.id}
                refTo={{ file: 'mail-' + s.messages.length, field: x.id }}
                label={'Confirmation · ' + x.id}
              />
            ))}
        {ready && data.role === 'assistant' && s.owner === 'assistant' && (
          <button className="link" onClick={() => open('scope')}>
            Review instruction <ArrowRight />
          </button>
        )}
      </div>
    </section>
  )
}
export function QueueGuide() {
  const { s, data, now } = useWorkspace()
  const p = priority(s, data.role, now)
  return (
    <Modal title="How priority works" subtitle="Demo queue rules · Eastern dates">
      <div className="modal-body scroll stack">
        <Hint>
          <strong>{s.analysis.insured}</strong>
          <p>{p.detail}</p>
        </Hint>
        <section>
          <h3>Start with your own cases</h3>
          <p>
            Cases you can act on come first. Work with a colleague, paused files, broker waits and closed
            files stay in separate groups. New work precedes the thirteen starting examples in each group.
          </p>
        </section>
        <section>
          <h3>Answer complete submissions the same day</h3>
          <p>
            Review approvals awaiting a response and changes that withdraw an earlier handoff first. Complete
            cases are due the day the evidence arrives. Older dates go first, including aged open checks and
            due reminders. For the same day, a file that fits the guide comes before a guide exception. A
            higher dollar limit alone does not change that fit.
          </p>
          <p>
            Underwriters can choose “In guide” for their own ready files. “Answer due” also includes
            exceptions. Only an approved quote-intent or decline message in the simulated outbox counts.
            Requests, handoffs and internal referrals are tracked separately.
          </p>
        </section>
        <section>
          <h3>Give the broker time to answer</h3>
          <p>
            Check again two weekdays after a request or a written promise. A reminder needs human review. A
            pause stops all outbound requests until its written release is confirmed.
          </p>
        </section>
        <section>
          <h3>What the time means</h3>
          <p>
            Today and Overdue refer to calendar dates in Eastern time, including weekends. A correction or
            transfer never resets the first deadline. Other rows show time from intake, assignment or the last
            request. Two weekdays for unanswered gaps and reminders is a demo assumption. No holidays or
            after-hours extensions are applied.
          </p>
        </section>
        <Hint>
          Press <kbd>N</kbd> for the next actionable case in the current filter and sort order or <kbd>/</kbd>{' '}
          to search. Use the sort menu for recent activity, oldest received or effective date.
        </Hint>
      </div>
    </Modal>
  )
}
