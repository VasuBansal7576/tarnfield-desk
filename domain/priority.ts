import { pendingNotice, settled, firstContact } from './delivery'
import { serviceClock } from './service'
import { current, PEOPLE, type Submission, type Role } from './model'
import { brokerPlan } from './requests'
import { releaseChoices, hasOpenHold } from './scope'
import { calendarDay, dayLabel, effectiveDay, since, weekdaysBetween } from './clock'

export type QueueGroup = 'Your next actions' | 'With a colleague' | 'Waiting' | 'Closed' | 'Open files'
export type Priority = {
  group: QueueGroup
  order: number
  risk: number
  reason: string
  age: string
  detail: string
  effective: number
  start: number
  due: boolean
  paused: boolean
  firstDue: boolean
  fitReady: boolean
  dueLabel: string
  serviceDay: number
  valueIssue: boolean
}
export function priority(s: Submission, role: Role, now: number): Priority {
  const latest = s.messages.at(-1)!
  const plan = brokerPlan(s, now)
  const effective = effectiveDay(current(s, 'application')?.application?.term)
  const today = calendarDay(now)
  const clock = serviceClock(s, now)
  const sinceReceipt = weekdaysBetween(calendarDay(s.received), today)
  const urgent = effective < Infinity && weekdaysBetween(today, effective) <= 3
  const blocked = hasOpenHold(s) && !releaseChoices(s).length
  const changed =
    (s.stage === 'review' && !!latest.withdrewHandoff) ||
    s.analysis.problems.some((p) => p.code === 'broker_value')
  const money = s.analysis.problems.some((p) => p.group === 'value' || p.code === 'missing_location_value')
  const pending =
    s.stage === 'waiting' ||
    (plan.deferred &&
      !plan.comparing &&
      !plan.toAsk.length &&
      !s.analysis.problems.some(
        (x) => x.internal && ['unsupported', 'wrong_entity', 'gl_only', 'source_check'].includes(x.code),
      ))
  const waiting = pending && !plan.due
  const own = role === s.owner
  const group: QueueGroup = settled(s)
    ? 'Closed'
    : blocked || waiting
      ? 'Waiting'
      : role === 'auditor'
        ? 'Open files'
        : own
          ? 'Your next actions'
          : 'With a colleague'
  // Saving a draft or doing clerical work must not restart a broker's clock.
  const start =
    s.stage === 'waiting'
      ? (s.sent.at(-1)?.time ?? s.updated)
      : s.stage === 'referred'
        ? (s.decisions.at(-1)?.time ?? s.updated)
        : s.stage === 'underwriting'
          ? (s.verification?.time ?? s.updated)
          : s.stage === 'manual'
            ? (s.manual?.time ?? s.updated)
            : s.returned
              ? s.updated
              : s.received
  const age = since(start, now)
  const reason =
    group === 'Closed'
      ? 'View decision'
      : pendingNotice(s)
        ? 'Response due'
        : blocked
          ? 'Paused by broker'
          : plan.paused
            ? 'Verify release'
            : waiting
              ? plan.promised
                ? 'Broker promised a file'
                : 'Awaiting broker'
              : plan.due
                ? 'Follow-up due'
                : s.returned
                  ? 'Returned for review'
                  : latest.withdrewHandoff && s.stage === 'review' && changed
                    ? 'Handoff withdrawn'
                    : s.stage === 'referred'
                      ? 'Referral to ' + PEOPLE[s.owner].short.toLowerCase()
                      : s.stage === 'manual'
                        ? 'Manual check'
                        : s.stage === 'underwriting'
                          ? s.analysis.exceptions.length
                            ? 'Guide exception'
                            : s.analysis.minimum === 'underwriter'
                              ? 'Decision ready'
                              : 'Above $10M authority'
                          : plan.comparing
                            ? 'Review new files'
                            : money
                              ? 'Check insured value'
                              : s.messages.length > 1 && s.analysis.problems.length
                                ? 'Broker replied'
                                : !s.analysis.problems.length
                                  ? s.analysis.exceptions.length
                                    ? 'Guide exception'
                                    : 'Ready to verify'
                                  : s.analysis.problems.length === 1
                                    ? s.analysis.problems[0].title
                                    : s.analysis.problems.length + ' open checks'
  const groupOrder = group === 'Closed' ? 4 : group === 'Waiting' ? 3 : group === 'With a colleague' ? 2 : 0
  const risk = pendingNotice(s)
    ? 0
    : changed
      ? 0
      : s.returned
        ? 1
        : urgent
          ? 2
          : plan.comparing
            ? 3
            : money
              ? 4
              : plan.due
                ? 5
                : s.stage === 'referred' || s.stage === 'manual'
                  ? 6
                  : !s.analysis.problems.length
                    ? 7
                    : 8
  // Protect withdrawals and decisions awaiting delivery. A completed packet
  // enters the queue immediately. Age outranks fit across different due dates.
  const firstDue =
    group !== 'Waiting' &&
    group !== 'Closed' &&
    !!clock.currentFit &&
    (clock.result === 'overdue' || clock.result === 'due')
  const fitReady = firstDue && clock.currentFit === 'guide'
  const dueLabel = firstDue ? (clock.result === 'overdue' ? 'Overdue' : 'Today') : ''
  const overdueTask = !firstDue && (plan.due || (!firstContact(s) && sinceReceipt >= 2))
  const tier =
    pendingNotice(s) || changed
      ? 0
      : (firstDue && clock.result === 'overdue') || overdueTask
        ? 1
        : firstDue
          ? 2
          : 3
  const serviceDay = firstDue ? calendarDay(clock.start!) : overdueTask ? calendarDay(s.received) : Infinity
  // The thirteen historical examples must never crowd new work out of a role's list.
  const order = groupOrder * 100 + (s.sandboxSeed ? 50 : 0) + tier * 10
  const detail = [
    firstDue &&
      (clock.result === 'overdue' ? 'Answer overdue' : 'Answer due today') +
        ' · Complete ' +
        dayLabel(serviceDay),
    fitReady && 'Fits guide',
    reason,
    urgent && 'Effective ' + dayLabel(effective),
    !pending && !blocked && sinceReceipt > 0 && sinceReceipt + ' weekdays since intake',
    pending ? 'Waiting ' + age : 'Open ' + age,
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    group,
    order,
    reason,
    detail,
    age,
    effective,
    start,
    due: plan.due,
    paused: blocked,
    firstDue,
    fitReady,
    dueLabel,
    serviceDay,
    risk: firstDue ? (fitReady ? 0 : 1) : risk,
    valueIssue: money,
  }
}
export function ordered(items: Submission[], role: Role, now: number) {
  return items
    .map((s) => ({ s, priority: priority(s, role, now) }))
    .sort(
      (a, b) =>
        a.priority.order - b.priority.order ||
        a.priority.serviceDay - b.priority.serviceDay ||
        a.priority.risk - b.priority.risk ||
        a.priority.effective - b.priority.effective ||
        a.priority.start - b.priority.start ||
        a.s.id.localeCompare(b.s.id),
    )
}
export function nextCase(items: Submission[], selected: string, role: Role, now: number) {
  return nextVisible(ordered(items, role, now), selected)
}
export function nextVisible(visible: ReturnType<typeof ordered>, selected: string) {
  const list = visible.filter(
    (t) => t.priority.group === 'Your next actions' || t.priority.group === 'Open files',
  )
  const index = list.findIndex((x) => x.s.id === selected)
  const next = list[(index + 1) % list.length]?.s
  return next?.id !== selected ? next : undefined
}
