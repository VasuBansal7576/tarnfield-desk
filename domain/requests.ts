import {
  activeFiles,
  current,
  lines,
  PEOPLE,
  type Submission,
  type Finding,
  type Source,
  type BrokerQuestion,
  type Analysis,
} from './model'
import { brokerFacts } from './brokerFacts'
import { authored } from './instructions'
import { hasOpenHold } from './scope'
import { calendarDay, followUpDay } from './clock'

/** Track an ask by its subject across successive versions of an attachment.
 * The key is internal, the question is always the actual wording reviewed. */
export function questions(problems: Finding[], includePending = false) {
  const out: BrokerQuestion[] = []
  for (const p of problems) {
    if (!p.ask || p.internal) {
      if (includePending && p.questions) out.push(...p.questions)
      continue
    }
    if (p.questions) {
      out.push(...p.questions)
      continue
    }
    const prior = out.find((q) => q.ask === p.ask)
    if (prior) {
      prior.refs.push(...p.refs)
      continue
    }
    const id =
      p.code === 'broker_value' || p.code === 'conflict'
        ? 'value'
        : p.group === 'history'
          ? 'history'
          : p.group === 'locations'
            ? p.code + '-' + p.detail.split(' has ')[0]
            : p.code
    const key = out.some((q) => q.id === id) ? id + '-' + out.length : id
    out.push({ id: key, title: p.title, ask: p.ask, group: p.group, refs: [...p.refs] })
  }
  return out
}
export function compose(s: Submission, insured: string, asking: BrokerQuestion[], reminder = false) {
  if (!asking.length) return ''
  const first = s.messages[0].from.split(' ')[0]
  const intro = /^[\p{L}][\p{L}'’-]{1,38}$/u.test(first)
    ? 'Hi ' + first[0].toUpperCase() + first.slice(1) + ','
    : 'Hello,'
  const prior = s.sent.at(-1)
  const heading = reminder
    ? 'Following up on ' + insured + '.'
    : prior && s.messages.length > prior.turn
      ? 'Thanks for the update on ' + insured + '.'
      : 'Thanks for sending ' + insured + '.'
  const items = asking.map(({ ask }, i) => (asking.length === 1 ? ask : i + 1 + '. ' + ask)).join('\n')
  return (
    intro +
    '\n\n' +
    heading +
    '\n' +
    items +
    '\n\nThanks,\n' +
    PEOPLE.assistant.name +
    ' | Tarnfield Commercial'
  )
}
type Status = 'new' | 'outstanding' | 'promised' | 'checking' | 'resolved'
export type TrackedQuestion = BrokerQuestion & {
  status: Status
  askedAt?: number
  latestRequest?: number
  reply?: Source
  evidence: Source[]
  dueDay?: number
  due?: boolean
  promise?: string
}
function promise(s: Submission, q: BrokerQuestion, turn: number) {
  const match =
    q.id.endsWith('-application') || /^broker_(?:gl|aggregate)-/.test(q.id)
      ? /\b(?:application|forms?)\b/i
      : q.id.endsWith('-schedule') || /^broker_(?:state|construction)-/.test(q.id)
        ? /\b(?:schedule|sov|workbook|forms?)\b/i
        : {
            history: /\b(?:loss(?:es| runs?)?|claims?|history|report|runs?)\b/i,
            locations: /\b(?:construction|building|site|location|schedule)\b/i,
            value: /\b(?:forms?|application|schedule|values?|tiv|numbers?|totals?|workbook|worksheet)\b/i,
            scope:
              q.id === 'formula_scope'
                ? /\b(?:property|values?|totals?|numbers?|schedule|site|location)\b/i
                : /\b(?:coverage|scope|propert\w*|interests?)\b/i,
            files: /\b(?:documents?|file|application|schedule|forms?|workbook)\b/i,
            guide: /\bguide\b/i,
          }[q.group]
  for (const m of s.messages.slice(turn).reverse()) {
    for (const l of authored(lines(m)).filter((x) => !x.id.endsWith('.S'))) {
      if (
        match.test(l.text) &&
        /\b(?:won['’]t|can['’]t|can(?:not| no longer)|unable to|will not|couldn['’]t|no longer (?:available|coming)|not available|never (?:going|coming))\b/i.test(
          l.text,
        )
      )
        return
      if (
        match.test(l.text) &&
        /\b(?:checking|verifying|confirming|waiting on)\b.{0,120}\b(?:will|we['’]ll|i['’]ll) (?:send|forward|follow up|confirm)\b/i.test(
          l.text,
        )
      )
        return {
          quote: l.text,
          at: m.receivedAt ?? s.updated,
          source: { file: 'mail-' + m.number, field: l.id },
        }
      const part = l.text
        .split(/(?<=[.!?])\s+|;/)
        .find(
          (x) =>
            match.test(x) &&
            /\b(?:to follow|will (?:send|forward|provide|get|share|upload)|i['’]ll (?:send|forward|provide|get|share)|we['’]ll (?:send|provide|forward)|awaiting|still (?:waiting|chasing)|coming (?:soon|later|tomorrow)|on (?:its|the) way|will follow|(?:should|will) (?:be|arrive) (?:here|tomorrow|soon))\b/i.test(
              x,
            ) &&
            !/\b(?:won['’]t|cannot|not|unable|refus\w*|never|no longer)\b/i.test(x),
        )
      if (
        part &&
        (turn ||
          /\b(?:to follow|will (?:follow|send|forward|provide|share|upload)|(?:i|we)['’]ll (?:send|forward|provide|share|upload))\b/i.test(
            part,
          ))
      )
        return {
          quote: part,
          at: m.receivedAt ?? s.updated,
          source: { file: 'mail-' + m.number, field: l.id },
        }
    }
  }
}
function supportingEvidence(s: Submission, q: BrokerQuestion): Source[] {
  if (q.id.startsWith('broker_')) return brokerFacts(s).find((f) => f.key === q.id)?.resolvedBy ?? []
  const a = current(s, 'application'),
    g = current(s, 'schedule'),
    sheet = g?.sheet
  if (q.id.endsWith('-application') && a) return [{ file: a.id, field: 'value' }]
  if (q.id.endsWith('-schedule') && g && sheet) return [{ file: g.id, field: sheet.totalRef }]
  if (q.group === 'history')
    return activeFiles(s)
      .filter((x) => x.history && !x.problems.length)
      .map((f) => ({ file: f.id, field: 'issued' }))
  if (q.group === 'locations' && sheet && g) {
    return sheet.sites
      .filter((r) => q.ask.includes(r.address))
      .map((r) => ({
        file: g.id,
        field: q.id.startsWith('missing_state')
          ? r.stateCell
          : q.id.startsWith('missing_construction')
            ? r.buildCell
            : r.cell,
      }))
  }
  if (q.group === 'scope' && s.scopeReview)
    return [{ file: 'mail-' + s.scopeReview.turn, field: s.scopeReview.line }]
  if (q.group === 'value' && a && g && sheet)
    return [
      { file: a.id, field: 'value' },
      { file: g.id, field: sheet.totalRef },
    ]
  return []
}
/** This is derived from the case only. Pending version selection and broker
 * promises are distinct from verified evidence, even if a blocker disappears. */
export function brokerPlan(
  s: Submission,
  now: number,
  analysis: Pick<Analysis, 'problems' | 'insured'> = s.analysis,
) {
  const inspecting = analysis.problems.some((p) => p.code === 'broker_operations' && p.internal)
  const currentQuestions = questions(
    analysis.problems.filter((p) => !inspecting || p.code !== 'broker_operations'),
    true,
  )
  const comparing = analysis.problems.some((p) => p.code === 'versions')
  const paused = hasOpenHold(s)
  const needsReader = inspecting || analysis.problems.some((x) => x.code === 'unclassified')
  const requested = new Map<string, { question: BrokerQuestion; first: number; last: number; turn: number }>()
  for (const sent of s.sent) {
    for (const q of sent.questions ?? [])
      requested.set(q.id, {
        question: q,
        first: requested.get(q.id)?.first ?? sent.time,
        last: sent.time,
        turn: sent.turn,
      })
  }
  const rows: TrackedQuestion[] = []
  for (const [id, old] of requested) {
    const active = currentQuestions.find((q) => q.id === id)
    const item = active ?? old.question
    const evidence = supportingEvidence(s, item)
    const waitingForReview = analysis.problems.some((p) => {
      if (p.code === 'versions')
        return p.refs.some((ref) => {
          const f = s.files.find((x) => x.id === ref.file)
          if (/^broker_(?:gl|aggregate)-/.test(item.id)) return f?.kind === 'application'
          if (/^broker_(?:state|construction)-/.test(item.id)) return f?.kind === 'schedule'
          if (item.id.startsWith('correction-')) return item.id.endsWith('-' + f?.kind)
          return (
            item.group === 'files' || (item.group === 'history' ? f?.history : f?.application || f?.sheet)
          )
        })
      return (
        p.code === 'unsupported' ||
        p.code === 'wrong_entity' ||
        p.code === 'source_check' ||
        p.code.startsWith('pdf_') ||
        (p.group === item.group && p.internal && !active && !item.id.startsWith('correction-'))
      )
    })
    const reply = active ? promise(s, item, old.turn) : undefined
    const status: Status =
      waitingForReview || (comparing && item.id.startsWith('correction-') && !evidence.length)
        ? 'checking'
        : active
          ? reply
            ? 'promised'
            : 'outstanding'
          : evidence.length || !analysis.problems.length
            ? 'resolved'
            : 'checking'
    const dueDay = followUpDay(reply?.at ?? old.last)
    rows.push({
      ...item,
      status,
      askedAt: old.first,
      latestRequest: old.last,
      evidence: status === 'resolved' ? evidence : [],
      reply: reply?.source,
      promise: reply?.quote,
      ...(['promised', 'outstanding'].includes(status) ? { dueDay, due: calendarDay(now) >= dueDay } : {}),
    })
  }
  for (const q of currentQuestions)
    if (!requested.has(q.id)) {
      // An unsolicited promise can precede the first assistant request.
      const pending = promise(s, q, 0)
      if (!pending) {
        rows.push({ ...q, status: 'new', evidence: [] })
        continue
      }
      const dueDay = followUpDay(pending.at)
      rows.push({
        ...q,
        status: 'promised',
        evidence: [],
        promise: pending.quote,
        reply: pending.source,
        dueDay,
        due: calendarDay(now) >= dueDay,
      })
    }
  const due = rows.some((q) => q.due) && !paused && !comparing
  const waiting = s.stage === 'waiting'
  const available =
    needsReader || paused || comparing || s.owner !== 'assistant' || !['waiting', 'review'].includes(s.stage)
      ? []
      : rows.filter((q) => (q.status === 'new' && !waiting) || q.due)
  const reminder = due && (waiting || available.every((q) => q.status !== 'new')) && !!available.length
  const asQuestion = ({ id, title, ask, refs, group }: BrokerQuestion): BrokerQuestion => ({
    id,
    title,
    ask,
    refs,
    group,
  })
  const toAsk = available.map(asQuestion)
  const draft = compose(s, analysis.insured, toAsk, reminder)
  const deferred = rows.some((q) => (q.status === 'outstanding' || q.status === 'promised') && !q.due)
  const followDays = rows.flatMap((q) => (!q.due && q.dueDay !== undefined ? [q.dueDay] : []))
  const reviewDay =
    followDays.length &&
    !paused &&
    !comparing &&
    !draft &&
    s.owner === 'assistant' &&
    ['waiting', 'review'].includes(s.stage)
      ? Math.min(...followDays)
      : undefined
  const scheduledDraft =
    reviewDay === undefined
      ? ''
      : compose(s, analysis.insured, rows.filter((q) => q.dueDay === reviewDay).map(asQuestion), true)
  return {
    rows,
    toAsk,
    paused,
    comparing,
    waiting,
    reminder,
    due,
    draft,
    deferred,
    reviewDay,
    scheduledDraft,
    open: rows.filter((q) => q.status !== 'resolved').length,
    resolved: rows.filter((q) => q.status === 'resolved').length,
    promised: rows.some((q) => q.status === 'promised' && !q.due),
  }
}
