import type { Rank } from './ranker'
import { type Packet, type Passage, packetKey, accessible, makePacket } from './evidence'
import { agentVersion, engine, modelName, weights } from './version'
import { requireThat, type Submission, type Role } from '../domain/model'

export type Tool =
  | 'readMail'
  | 'readLimit'
  | 'locateRow'
  | 'checkForm'
  | 'reviewClaims'
  | 'search'
  | 'corroborate'
  | 'scanNotes'
export const toolNames: Record<Tool, string> = {
  readMail: 'Read the latest message',
  readLimit: 'Check the liability request',
  locateRow: 'Trace the location',
  checkForm: 'Read the application',
  reviewClaims: 'Read the loss report',
  search: 'Search the file',
  corroborate: 'Find another source',
  scanNotes: 'Check additional notes',
}
type Task = { tool: Tool; question: string; choices: Passage[]; related?: string }
type Match = { passage: Passage; score: number }
export type Step = { tool: Tool; question: string; compared: number; related?: string; hits: Match[] }
export type Journal = {
  version: typeof agentVersion
  weights: string
  id: string
  revision: number
  basis: string
  question: string
  elapsed: number
  scores: number[][]
}
export type Investigation = { journal: Journal; steps: Step[] }
export type Note = { journal: Journal; chosen: string[]; savedAt: number; by: Role }
export const leadQuestions = {
  amount: 'What amount does the broker want us to use?',
  coverage: 'What construction material was confirmed by the survey of the building?',
  claims: 'Is there an open claim or a prior loss at this property?',
  permission: 'Can we proceed or must work on this account stop? What did the broker ask us to wait for?',
  general: 'What does the broker want reviewed for this insurance submission?',
}
function route(line: string, focus: Packet['focus']) {
  if (/\b(?:construction|frame|masonry|steel|timber|wood|fire-resistant|framing)\b/i.test(line))
    return 'building'
  if (/\b(?:liability|per occurrence|GL|aggregate)\b/i.test(line) && !/\bproperty\b/i.test(line))
    return 'liability'
  if (/\b(?:prior loss|loss runs?|damage|incident|claim)\b/i.test(line) || focus === 'claims')
    return 'history'
  return 'value'
}

function plan(packet: Packet, question: string, run: (task: Task) => Match[] | undefined): Step[] {
  const p = packet.passages,
    steps: Step[] = []
  function take(tool: Tool, question: string, choices: Passage[], related?: string) {
    if (!choices.length) return undefined
    const hits = run({ tool, question, choices, related })
    if (!hits) return undefined
    steps.push({ tool, question, compared: choices.length, ...(related ? { related } : {}), hits })
    return hits[0].passage
  }
  if (question) {
    // Domain labels distinguish a company from its trade, the policy term
    // from the loss period and a broker from the signatory. Keep free search
    // when there is no structured field, including unsupported documents.
    const fields = /\b(industry|sector|business activity|type of business|business is)\b/i.test(question)
      ? ['industry']
      : /\b(?:which|name of|who is the)\s+(?:insurance )?broker\b/i.test(question)
        ? ['broker']
        : /\b(coverage|insurance|policy)\b/i.test(question) &&
            /\b(starts?|effective|begin|inception|term)\b/i.test(question)
          ? ['term']
          : []
    const typed = p.filter((a) => a.group === 'application' && fields.includes(a.source.field))
    const top = take('search', question, typed.length ? typed : p)
    if (top && relevant(question, steps[0].hits[0])) {
      // The first inference decides which file to exclude and which text to
      // carry into a second search. These are passages, never instructions.
      const other = p.filter(
        (a) =>
          !typed.length &&
          a.source.file !== top.source.file &&
          a.title !== 'Quoted history' &&
          sharesSubject(question, top, a),
      )
      take('corroborate', question + ' Related evidence: ' + top.text.slice(0, 115), other, top.id)
    }
    return steps
  }
  const latest = p.filter((a) => a.group === 'mail' && a.turn === packet.turn && a.title !== 'Quoted history')
  const body = latest.filter(
    (a) => a.title === 'Broker message' && (a.text.split(' ').length >= 4 || /[$\d?!]/.test(a.text)),
  )
  const authored = body.length ? body : latest
  const glQuestion = 'What amount of liability coverage is required for this property?'
  const liability = packet.flags.includes('broker_gl')
  const building = packet.flags.includes('broker_construction')
  const line = take('readMail', liability && !building ? glQuestion : leadQuestions[packet.focus], authored)
  const change = liability && building ? take('readLimit', glQuestion, authored) : undefined
  const text = line?.text || ''
  const target = route(text, packet.focus)
  const mail = text.slice(0, 160)
  const material = target === 'building' || building
  const locationQuestion = material
    ? 'Which building material is reported for the location?'
    : 'Which insured value is at the location?'
  const rows = p.filter(
    (a) => a.group === 'schedule' && a.title === (material ? 'Building construction' : 'Location value'),
  )
  const totals = p.filter((a) => a.group === 'schedule' && a.title === 'Sum of location rows')
  // A date or a requested limit is not a location reference. Prefer the
  // account total unless the selected line identifies a particular site.
  const referencesSite =
    rows.some((a) => {
      const street = a.text.split(',')[0].toLowerCase().trim()
      return street.length > 3 && text.toLowerCase().includes(street)
    }) || /\b(?:site|location|building|warehouse)\s*(?:#|no\.?)?\s*(?:\d+|[A-Z])\b/i.test(text)
  const useTotal =
    !material &&
    totals.length > 0 &&
    (packet.flags.includes('conflict') || (!referencesSite && packet.focus !== 'amount'))
  const choices = useTotal ? totals : rows.length ? rows : totals
  const row = take(
    'locateRow',
    (useTotal ? 'What is the total of the current location rows?' : locationQuestion) + ' ' + mail,
    choices,
    line?.id,
  )
  const gl = target === 'liability' || liability
  const application = gl
    ? 'What is the requested general liability limit per occurrence?'
    : 'What total amount of property is insured on this application?'
  const context = gl ? change || line : row
  const form = p.filter((a) => a.group === 'application' && a.title !== 'Document note')
  take('checkForm', application + ' ' + (context?.text || ''), form, context?.id)
  const date = packet.flags.includes('stale_history')
  const claims = date
    ? 'When was the claims report issued?'
    : target === 'history'
      ? 'What damage was reported in this claim? ' + mail
      : 'What damage was reported in this claim?'
  const history = p.filter(
    (a) =>
      a.group === 'history' &&
      (date ? /^(issued|start|end)$/ : /^(claims|description|incurred|paid|reserve|status)$/).test(
        a.source.field,
      ),
  )
  take('reviewClaims', claims, history, target === 'history' ? line?.id : undefined)
  const additional = p.filter((a) => a.group === 'other' || a.title === 'Document note')
  if (additional.length)
    take(
      'scanNotes',
      'Are restrictions, exceptions or changes stated elsewhere? ' + mail,
      additional,
      line?.id,
    )
  return steps
}

function sharesSubject(q: string, top: Passage, other: Passage) {
  const data = accessible(other)
  // Require corroboration to refer to the same street number, limit or loss.
  // A policy date in a claims packet cannot corroborate the proposed term.
  const address = q.match(/\b(\d{1,6})\s+[A-Za-z][A-Za-z'’.-]*/)?.[1]
  if (address && !new RegExp('\\b' + address + '\\b').test(other.text)) return false
  if (/\b(liability|gl|limit|aggregate|occurrence)\b/i.test(q))
    return /\b(liability|gl)\b/i.test(data) && /\d/.test(other.text)
  if (top.group === 'history') return /\b(loss|paid|claims?|reserve|incurred|incident)\b/i.test(other.text)
  if (top.group === 'schedule' && other.group === 'history') return false
  if (top.group === 'application' && other.group === 'history') return false
  return true
}

// A ranker will choose a winner even for an irrelevant question. Suppress
// unsupported suggestions. These are conservative retrieval cues, not odds.
function relevant(question: string, match: Match) {
  const terms = (str: string) =>
    str
      .toLowerCase()
      .match(/[\p{L}\d]+/gu)
      ?.map((s) => s.replace(/s$/, '')) || []
  const common = new Set(
    terms(
      'the and any that has this what who which where was were with how are does they for there did have been had policy tell from about please need their amount show could can file case report detail information',
    ),
  )
  const keywords = terms(question).filter((t) => (t.length >= 3 || /^\d+$|^gl$/.test(t)) && !common.has(t))
  const hay = terms(accessible(match.passage))
  const overlap = keywords.filter((t) => hay.includes(t))
  const street = question.match(/\b(\d{1,6})\s+[A-Za-z][A-Za-z'’.-]*/)?.[1]
  if (street && !hay.includes(street)) return false
  // Common underwriting subjects absent from the normal application. A
  // matching location alone says nothing about its fire protection or age.
  const exact =
    question
      .toLowerCase()
      .match(
        /\b(?:roof|sprinklers?|asbestos|cyber|flood|alarms?|earthquake|deductibles?|premium|distance|elevation|vacancy|age|built in \d{4}|mold|piracy|zoning|hydrants?|wiring|plumbing)\b/g,
      ) ?? []
  if (exact.some((word) => !hay.includes(word.replace(/s$/, '')))) return false
  return (
    match.score >= 1 ||
    (match.score > -8 &&
      overlap.length > 0 &&
      (overlap.length >= Math.min(2, keywords.length) || match.score > -6))
  )
}
export function visibleSteps(steps: Step[]) {
  if (steps[0]?.tool !== 'search')
    return steps.filter(
      (s) =>
        s.tool !== 'scanNotes' ||
        s.hits[0].score >= 0 ||
        /\b(hold|wait|until|exclude|omit|conditional|subject to|instead|unable|unconfirmed|pending|change[ds]?|replace|except|ignore|correction|pause|withdraw)\b/i.test(
          s.hits[0].passage.text,
        ),
    )
  const q = steps[0].question
  if (!relevant(q, steps[0].hits[0])) return []
  return steps.filter((s, i) => i === 0 || relevant(q, s.hits[0]))
}

function order(t: Task, scores: number[]): Match[] {
  requireThat(
    scores.length === t.choices.length && scores.every((n) => Number.isFinite(n) && Math.abs(n) < 100),
    'The evidence scores do not match this file.',
  )
  return t.choices
    .map((passage, i) => ({ passage, score: scores[i] }))
    .sort((a, b) => b.score - a.score || a.passage.id.localeCompare(b.passage.id, 'en'))
    .slice(0, 4)
}

/** Each round observes the previous model selection before it constructs the
 * next tool input. No evaluation targets, fixture names or cached answers. */
export async function investigate(
  packet: Packet,
  query: string,
  rank: Rank,
  progress?: (name: Tool) => void,
): Promise<Investigation> {
  const question = query.replace(/\s+/g, ' ').trim()
  requireThat(question.length <= 220, 'Shorten the search to 220 characters.')
  requireThat(packet.passages.length > 0, 'No supported passages. Review the original files.')
  const clock = performance.now()
  const scores: number[][] = []
  let steps: Step[] = []
  for (let i = 0; i <= 8; i++) {
    const queue: Task[] = []
    let k = 0
    steps = plan(packet, question, (task) => {
      if (k < scores.length) return order(task, scores[k++])
      if (!queue.length) queue.push(task)
      return undefined
    })
    if (!queue.length) break
    const task = queue[0]
    progress?.(task.tool)
    const res = await rank(task.choices.map((c) => ({ question: task.question, passage: accessible(c) })))
    order(task, res)
    scores.push(res)
  }
  requireThat(steps.length > 0 && scores.length === steps.length, 'The evidence review did not finish.')
  return {
    steps,
    journal: {
      version: agentVersion,
      weights,
      id: packet.id,
      revision: packet.revision,
      basis: await packetKey(packet),
      question,
      elapsed: Math.round(performance.now() - clock),
      scores,
    },
  }
}

export function reconstruct(packet: Packet, journal: Journal) {
  let i = 0
  requireThat(
    journal.version === agentVersion &&
      journal.weights === weights &&
      journal.id === packet.id &&
      journal.revision === packet.revision,
    'The evidence review is for a different file.',
  )
  const steps = plan(packet, journal.question, (task) => {
    const scores = journal.scores[i++]
    requireThat(!!scores, 'An evidence search step is missing.')
    return order(task, scores)
  })
  requireThat(i > 0 && i === journal.scores.length, 'Unexpected evidence search step.')
  return steps
}

/** Browser observations are not attestations. Only server-resolved references
 * and score provenance survive. A saved read cannot amend a fact or a gate. */
export async function readJournal(s: Submission, journal: Journal) {
  const packet = makePacket(s)
  requireThat(journal.basis === (await packetKey(packet)), 'The evidence changed. Rerun the AI review.', 409)
  return reconstruct(packet, journal)
}
export function selections(steps: Step[]) {
  return [...new Set(visibleSteps(steps).map((x) => x.hits[0].passage.id))]
}
export function exportTrace(packet: Packet, result: Investigation) {
  return {
    warning: 'Local model observation. Recheck source evidence. No decision or numerical authority.',
    model: modelName,
    engine,
    receipt: result.journal,
    passages: packet.passages,
    documents: packet.documents,
    omitted: packet.omitted,
    steps: result.steps.map((step) => ({
      ...step,
      hits: step.hits.map((h) => ({ id: h.passage.id, score: h.score })),
    })),
  }
}
