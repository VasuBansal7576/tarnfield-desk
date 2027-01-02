import {
  activeFiles,
  lines,
  type Source,
  type Submission,
  type DocumentFile,
  usd,
  sha,
} from '../domain/model'
import { agentVersion, weights } from './version'

export type Group = 'mail' | 'application' | 'schedule' | 'history' | 'other'
export type Passage = {
  id: string
  group: Group
  turn: number
  source: Source
  location: string
  title: string
  text: string
  /** Extra context is used for ranking only. Display the transcription, never
   * the search features, as the original. */
  context: string
}
export type Packet = {
  id: string
  revision: number
  turn: number
  passages: Passage[]
  documents: { id: string; name: string; kind: string; count: number }[]
  omitted: number
  inputs: string[]
  flags: string[]
  focus: 'amount' | 'claims' | 'coverage' | 'permission' | 'general'
}
const fields: Record<string, string> = {
  insured: 'Named insured',
  industry: 'Business activity and industry',
  broker: 'Broker of record',
  value: 'Total insured property value',
  sales: 'Annual sales',
  lines: 'Coverage requested',
  gl: 'General liability limit per occurrence',
  aggregate: 'General liability aggregate',
  term: 'Coverage start date and policy term',
  issued: 'Claims report issued',
  start: 'Claims history start',
  end: 'Claims history end',
  date: 'Date of loss',
  claims: 'Claims reported',
  description: 'Claim description',
  status: 'Claim status',
  paid: 'Amount paid',
  reserve: 'Open reserves',
  incurred: 'Total incurred',
  policy: 'Policy number',
  basis: 'Valuation basis',
}
const tidy = (s: string) => s.replace(/\s+/gu, ' ').trim()
function attachment(f: DocumentFile, prefix: string) {
  const found: Passage[] = []
  const doc = (field: string, title: string, text: string, location: string, context = '') => {
    if (!text.trim() || found.some((t) => t.source.field === field)) return
    found.push({
      id: prefix + '/' + field,
      group: f.kind === 'unsupported' ? 'other' : f.kind,
      turn: f.mail,
      source: { file: f.id, field },
      title,
      location,
      text: tidy(text).slice(0, 510),
      context,
    })
  }
  if (f.type === 'pdf') {
    for (const [field, m] of Object.entries(f.marks)) {
      if (!m.text || !m.page) continue
      const issue = m.disagreement
      // A disputed field cannot be summarized by picking one of its values.
      const quote = issue ? 'Conflicting readings · ' + issue.first + ' / ' + issue.second : m.text
      const title = field.startsWith('passage')
        ? 'Document note'
        : (fields[field] ?? m.typedLabel ?? field.replace(/([a-z])([A-Z])/g, '$1 $2'))
      const area =
        f.kind === 'history'
          ? 'Claims history'
          : f.kind === 'application'
            ? 'Insurance application'
            : 'Submitted PDF'
      // Do not let a claims variant reuse the wrong label or enter duplicate text twice.
      if (field === 'claims' && f.marks.incurred?.text === m.text) continue
      doc(
        field,
        f.kind === 'history' && field === 'lines' ? 'Coverage in loss report' : title,
        quote,
        'p. ' + m.page,
        area +
          (field === 'industry'
            ? ' · Nature of business of the insured company'
            : field === 'broker'
              ? ' · Insurance brokerage submitting the request'
              : '') +
          (f.scan ? ' · checked scan' : '') +
          (issue ? ' · disagreement' : ''),
      )
    }
  }
  if (f.sheet) {
    const t = f.sheet
    for (const site of t.sites) {
      const where = site.address + ', ' + site.state
      const at = (cell: string) => t.title + '!' + cell
      if (site.cell && site.amount != null)
        doc(
          site.cell,
          'Location value',
          where + ' · ' + usd(site.amount),
          at(site.cell),
          'Insured property value at this address in USD',
        )
      if (site.buildCell && site.construction)
        doc(
          site.buildCell,
          'Building construction',
          where + ' · ' + site.construction,
          at(site.buildCell),
          'Construction type or building material at property',
        )
      if (site.stateCell && site.state)
        doc(
          site.stateCell,
          'Risk location',
          where,
          at(site.stateCell),
          'State and street address of insured property',
        )
      for (const k of ['building', 'contents', 'income'] as const) {
        const part = site.fields?.[k]
        if (!part?.cell) continue
        const heading = {
          building: 'Building limit',
          income: 'Business income limit',
          contents: 'Contents limit',
        }[k]
        doc(
          part.cell,
          heading,
          where + ' · ' + usd(part.amount),
          at(part.cell),
          'Property schedule · ' + k + ' insurance',
        )
      }
    }
    if (t.totalRef && t.total != null)
      doc(
        t.totalRef,
        'Sum of location rows',
        usd(t.total),
        t.title + '!' + t.totalRef,
        'Total insured property value in the location schedule · calculated',
      )
    if (t.renewal) {
      const prior = t.renewal.prior
      if (prior.totalRef && prior.total != null)
        doc(
          prior.totalRef,
          'Prior year · ' + prior.title,
          usd(prior.total),
          t.title + '!' + prior.totalRef,
          'Prior policy year values. Exclude from current total.',
        )
    }
  }
  return found
}

export function makePacket(s: Submission): Packet {
  const turn = s.messages.at(-1)!.number
  const mails: Passage[] = []
  for (const m of [...s.messages].reverse()) {
    const sourceLines = lines(m)
    let quoted = false
    for (const row of sourceLines) {
      if (/^on .{2,150}wrote:$|^-{2,}\s*(original(?: message)?|forwarded message)/i.test(row.text))
        quoted = true
      const archived = quoted || /^>/.test(row.text)
      const subject = row.id.endsWith('.S')
      if (
        !subject &&
        /^(hi|hello|dear|best|thank(s| you)|regards|cheers)(?:\s+\w{1,22})?[,!.]?$/i.test(row.text)
      )
        continue
      mails.push({
        id: row.id,
        group: 'mail',
        turn: m.number,
        source: { file: 'mail-' + m.number, field: row.id },
        location: row.id,
        title: archived ? 'Quoted history' : subject ? 'Email subject' : 'Broker message',
        text: tidy(row.text).slice(0, 510),
        context: archived
          ? 'Quoted earlier message'
          : m.number === turn
            ? 'Latest broker email'
            : 'Earlier broker email',
      })
    }
  }
  const docs = activeFiles(s)
    .map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      spans: attachment(f, 'D' + (s.files.indexOf(f) + 1)),
    }))
    .reverse()
  // Fair allocation. One verbose form cannot exhaust the budget for the next attachment.
  const passages: Passage[] = mails.slice(0, 22)
  for (let i = 0; passages.length < 104 && i < 104; i++) {
    let grew = false
    for (const d of docs)
      if (d.spans[i] && passages.length < 104) {
        passages.push(d.spans[i])
        grew = true
      }
    if (!grew) break
  }
  const blockers = s.analysis.problems
  const notices = s.messages
    .at(-1)!
    .body.split(/\r?\n/)
    .filter((s) => !s.startsWith('>'))
  const focus = blockers.some((p) => /pause|hold|permission/.test(p.code))
    ? 'permission'
    : blockers.some((p) => p.code === 'broker_gl' || p.code === 'broker_construction')
      ? 'coverage'
      : blockers.some((p) => p.group === 'value' || p.code === 'broker_value')
        ? 'amount'
        : blockers.some((p) => p.group === 'history') ||
            notices.some((t) =>
              /\b(open|recent|outstanding|pending|prior|unresolved)\s+(loss|claim|incident)s?\b/i.test(t),
            )
          ? 'claims'
          : 'general'
  return {
    id: s.id,
    revision: s.rev,
    turn,
    focus,
    flags: blockers.map((p) => p.code).sort(),
    inputs: s.messages.map((m) => m.hash),
    passages,
    documents: docs.map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      count: passages.filter((p) => p.source.file === d.id).length,
    })),
    omitted: mails.length + docs.reduce((sum, d) => sum + d.spans.length, 0) - passages.length,
  }
}
export function packetKey(packet: Packet) {
  return sha(JSON.stringify({ version: agentVersion, weights, packet }))
}
export function accessible(p: Passage) {
  return [p.context, p.title, p.text].filter(Boolean).join('. ')
}
