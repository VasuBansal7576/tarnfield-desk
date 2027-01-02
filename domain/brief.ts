import {
  activeFiles,
  current,
  lines,
  source,
  usd,
  type DocumentFile,
  type Source,
  type Submission,
} from './model'
import { comparePeriods } from './renewal'
import { reviewedSheet } from './scope'
import { valueNotices } from './values'

export type Citation = { text: string; source: Source }
export type FactRow = { label: string; values: Citation[]; attention?: boolean }
export type Brief = {
  schema: 'tarnfield.brief.v1'
  total: Citation[]
  profile: FactRow[]
  sites: FactRow[]
  losses: FactRow[]
  changes: FactRow[]
  exceptions: Citation[]
  email: Citation
  guide: string
  recommendation: string
}
const cite = (text: string, where: Source): Citation => ({ text, source: where })
const field = (f: DocumentFile, k: string, text: string) => cite(text, source(f, k))
const number = (f: DocumentFile, k: string, v: number | null) => field(f, k, usd(v))

export function compareFiles(old: DocumentFile, next: DocumentFile) {
  const rows: FactRow[] = []
  const pair = (
    label: string,
    a: string | number | null,
    b: string | number | null,
    prev: string,
    cur = prev,
  ) => {
    if (a === b) return
    const asText = (v: string | number | null) => (typeof v === 'number' ? usd(v) : v || 'Missing')
    rows.push({ label, values: [field(old, prev, asText(a)), field(next, cur, asText(b))] })
  }
  const a = old.application,
    b = next.application
  if (a && b) {
    const conflict = old.concerns?.find((c) => old.marks[c.field]?.disagreement)
    const values = conflict && old.marks[conflict.field]?.disagreement
    if (conflict && values && b.value) {
      pair(
        'Application value',
        values.first + ' or ' + values.second + ' · disputed',
        b.value,
        conflict.field,
        'value',
      )
    } else pair('Application value', a.value, b.value, 'value')
    pair('Effective date', a.term, b.term, 'term')
    pair('Industry', a.industry, b.industry, 'industry')
    pair('Coverage', a.lines.join(' + '), b.lines.join(' + '), 'lines')
    pair('GL limit', a.gl, b.gl, 'gl')
    pair('GL aggregate', a.aggregate, b.aggregate, 'aggregate')
    pair('Sales', a.sales, b.sales, 'sales')
  }
  if (old.history && next.history) {
    pair('Loss run issued', old.history.issued, next.history.issued, 'issued')
    pair('Coverage', old.history.lines.join(' + '), next.history.lines.join(' + '), 'lines')
    pair('Period ends', old.history.spans.at(-1)?.[1] ?? '', next.history.spans.at(-1)?.[1] ?? '', 'end')
    pair(
      'Incurred',
      old.history.incurred,
      next.history.incurred,
      old.marks.incurred ? 'incurred' : 'claims',
      next.marks.incurred ? 'incurred' : 'claims',
    )
  }
  if (old.sheet && next.sheet) {
    for (const location of old.sheet.sites) {
      const match = next.sheet.sites.filter((y) => y.address === location.address)
      if (match.length !== 1) {
        rows.push({
          label: location.address + ' · original row unmatched',
          values: [number(old, location.cell, location.amount)],
          attention: true,
        })
        continue
      }
      const row = match[0]
      pair(row.address, location.amount, row.amount, location.cell, row.cell)
      pair(
        row.address + ' · construction',
        location.construction,
        row.construction,
        location.buildCell,
        row.buildCell,
      )
      pair(row.address + ' · state', location.state, row.state, location.stateCell, row.stateCell)
      for (const part of ['building', 'contents', 'income'] as const) {
        const left = location.fields?.[part],
          right = row.fields?.[part]
        if (left && right) pair(row.address + ' · ' + part, left.amount, right.amount, left.cell, right.cell)
      }
    }
    for (const row of next.sheet.sites) {
      if (!old.sheet.sites.some((r) => r.address === row.address))
        rows.push({
          label: row.address + ' · new row',
          values: [number(next, row.cell, row.amount)],
          attention: true,
        })
    }
  }
  if (old.insured && next.insured && old.insured !== next.insured)
    pair(
      'Named insured',
      old.insured,
      next.insured,
      old.sheet?.totalRef ?? 'insured',
      next.sheet?.totalRef ?? 'insured',
    )
  return rows
}

export function changesFor(s: Submission) {
  return s.retired.flatMap((id) => {
    const old = s.files.find((f) => f.id === id)
    if (!old) return []
    const replacements = activeFiles(s).filter(
      (f) =>
        f.kind === old.kind &&
        f.mail > old.mail &&
        (!old.history || f.history?.lines.some((l) => old.history!.lines.includes(l))),
    )
    return replacements.length === 1 ? compareFiles(old, replacements[0]) : []
  })
}
/** Create only from selected, reconciled evidence. Missing figures never become zero. */
export function briefFor(s: Submission, evidence: string, review = s.verification?.mailReview): Brief | null {
  const a = current(s, 'application'),
    g = current(s, 'schedule'),
    app = a?.application,
    sheet = reviewedSheet(s)
  const latest = s.messages.at(-1)!
  const support = lines(latest).find((x) => x.id === evidence)
  if (
    !a ||
    !app ||
    !g ||
    !sheet ||
    !s.analysis.amount ||
    s.analysis.problems.length ||
    !support ||
    s.analysis.amount !== app.value ||
    sheet.total !== app.value
  )
    return null
  const profile = [
    { label: 'Activity', values: [field(a, 'industry', app.industry)] },
    { label: 'Term', values: [field(a, 'term', app.term)] },
    { label: 'Coverage', values: [field(a, 'lines', app.lines.join(' + '))] },
  ]
  if (a.marks.value?.typedLabel)
    profile.push({
      label: 'Fillable PDF',
      values: [field(a, 'value', 'Saved and visible values match on page ' + a.marks.value.page)],
    })
  if (app.gl)
    profile.push({
      label: 'GL limits',
      values: [
        field(a, 'gl', usd(app.gl) + ' per occurrence'),
        ...(app.aggregate ? [field(a, 'aggregate', usd(app.aggregate) + ' aggregate')] : []),
      ],
    })
  if (app.sales) profile.push({ label: 'Annual sales', values: [number(a, 'sales', app.sales)] })
  const sites = sheet.sites.map((row) => ({
    label: row.address,
    values: [
      field(g, row.stateCell, row.state),
      field(g, row.buildCell, row.construction),
      number(g, row.cell, row.amount),
    ],
  }))
  const losses = activeFiles(s)
    .filter((f) => f.history)
    .map((f) => {
      const h = f.history!
      const values = [
        field(
          f,
          'claims',
          h.claims === 0 ? 'No claims reported' : String(h.claims) + (h.claims === 1 ? ' claim' : ' claims'),
        ),
      ]
      if (h.description) values.push(field(f, 'description', h.description))
      if (h.status) values.push(field(f, 'status', h.status))
      if (h.incurred)
        values.push(field(f, f.marks.incurred ? 'incurred' : 'paid', usd(h.incurred) + ' incurred'))
      if (f.marks.reserve && h.claims) values.push(field(f, 'reserve', f.marks.reserve.text + ' reserved'))
      values.push(field(f, 'issued', 'Issued ' + h.issued))
      return { label: h.lines.join(' + '), values, attention: h.status.toLowerCase() === 'open' }
    })
  const changes = changesFor(s)
  if (review) {
    const checked = s.messages.flatMap((m) =>
      lines(m)
        .filter((l) => review.lines.includes(l.id))
        .map((l) => cite(l.text, { file: 'mail-' + m.number, field: l.id })),
    )
    if (checked.length !== review.lines.length) return null
    changes.push({ label: 'Assistant check · ' + review.reason, values: checked, attention: true })
  }
  const periods = comparePeriods(sheet)
  if (periods) {
    changes.push({
      label: 'Values by term',
      values: [
        field(g, periods.prior.header, periods.prior.title),
        field(g, periods.proposed.header, periods.proposed.title),
      ],
    })
    for (const { site, prior } of periods.changed)
      changes.push({
        label: site.address + ' · renewal',
        values: [number(g, prior.cell, prior.amount), number(g, site.cell, site.amount)],
        attention: true,
      })
  }
  for (const v of valueNotices(s).filter((v) => !v.needs.length && !v.superseded))
    changes.push({
      label: 'Broker confirmation',
      values: [cite(v.text, { file: 'mail-' + v.turn, field: v.line })],
    })
  for (const fact of s.analysis.statements ?? []) {
    if (!fact.resolvedBy) continue
    const message = s.messages[fact.turn - 1]
    const line = lines(message).find((x) => x.id === fact.line)
    if (!line) continue
    const proof = fact.resolvedBy.map((ref) => {
      const link = s.files.find((f) => f.id === ref.file)
      const source =
        link?.sheet?.rows.flat().find((c) => c.r === ref.field)?.value ??
        link?.marks[ref.field]?.text ??
        s.messages.flatMap(lines).find((l) => l.id === ref.field)?.text
      return cite(source ?? 'View evidence', ref)
    })
    if (
      changes.some(
        (x) => x.label === 'Resolved · ' + fact.title && x.values.some((v) => v.text === line.text),
      )
    )
      continue
    changes.push({ label: 'Resolved · ' + fact.title, values: [cite(line.text, fact.refs[0]), ...proof] })
  }
  for (const check of s.specialist ?? []) {
    const m = s.messages.find((t) => lines(t).some((l) => l.id === check.line))
    const proof = m && lines(m).find((x) => x.id === check.line)
    if (proof && m)
      changes.push({
        label: check.items.includes('communication-' + m.number)
          ? 'Administrative review'
          : 'Specialist review',
        values: [cite(check.reason + ' · ' + proof.text, { file: 'mail-' + m.number, field: proof.id })],
      })
  }
  for (const flagged of s.readingFlags ?? []) {
    const message = s.messages[flagged.turn - 1]
    const line = lines(message).find((x) => x.id === flagged.line)
    if (line)
      changes.push({
        label: flagged.kind === 'hold' ? 'Pause flagged by reviewer' : 'Clarification flagged by reviewer',
        values: [cite(line.text, { file: 'mail-' + message.number, field: line.id })],
      })
  }
  for (const form of s.files)
    for (const issue of form.concerns ?? [])
      if (issue.kind === 'pause')
        changes.push({
          label: 'Pause on original form',
          attention: true,
          values: [field(form, issue.field, form.marks[issue.field].text)],
        })
  if (s.release) {
    const message = s.messages[s.release.turn - 1]
    const line = lines(message).find((x) => x.id === s.release!.line)
    if (line)
      changes.push({
        label: 'Written release',
        values: [cite(line.text, { file: 'mail-' + message.number, field: line.id })],
      })
  }
  if (s.scopeReview) {
    const m = s.messages[s.scopeReview.turn - 1]
    const line = lines(m).find((x) => x.id === s.scopeReview!.line)
    if (line && line.id !== support.id)
      changes.push({
        label: 'Scope confirmed',
        values: [cite(line.text, { file: 'mail-' + m.number, field: line.id })],
      })
  }
  return {
    schema: 'tarnfield.brief.v1',
    total: [number(a, 'value', app.value), number(g, sheet.totalRef, sheet.total)],
    profile,
    sites,
    losses,
    changes,
    exceptions: s.analysis.exceptions.flatMap((p) => p.refs.map((r) => cite(p.detail, r))),
    email: cite(support.text, { file: 'mail-' + latest.number, field: support.id }),
    guide: s.analysis.guide,
    recommendation: s.analysis.recommendation,
  }
}
export function missingCitations(s: Submission, b: Brief) {
  const references = [
    b.email,
    ...b.total,
    ...b.exceptions,
    ...[...b.profile, ...b.sites, ...b.losses, ...b.changes].flatMap((x) => x.values),
  ]
  return references.filter(({ source: r }) => {
    if (r.file.startsWith('mail-')) {
      const message = s.messages[Number(r.file.slice(5)) - 1]
      return !message || !lines(message).some((l) => l.id === r.field)
    }
    const f = s.files.find((f) => f.id === r.file)
    return (
      !f ||
      (!f.marks[r.field] &&
        !f.sheet?.rows.some((row) => row.some((c) => c.r === r.field)) &&
        f.sheet?.totalRef !== r.field)
    )
  })
}
export function handoffNote(s: Submission) {
  const sheet = reviewedSheet(s)
  if (!s.analysis.amount || !sheet) return ''
  const changes = changesFor(s)
  const history = activeFiles(s)
    .filter((f) => f.history?.claims)
    .map((f) => f.history!)
  return [
    activeFiles(s).some((f) => f.scan)
      ? 'Assistant-checked scans on file. Independently verify the amount on the original pages.'
      : '',
    usd(s.analysis.amount) +
      ' across ' +
      sheet.sites.length +
      (sheet.sites.length === 1 ? ' location.' : ' locations.'),
    comparePeriods(sheet)?.note ?? '',
    ...changes
      .slice(0, 3)
      .map((item) => item.label + ' · ' + item.values.map((v) => v.text).join(' → ') + '.'),
    ...history.map(
      (h) =>
        (h.status || 'Reported') +
        ' claim history · ' +
        usd(h.incurred) +
        ' incurred' +
        (h.description ? ' for ' + h.description.toLowerCase() : '') +
        '.',
    ),
    ...s.analysis.exceptions.map((x) => x.detail),
    s.release ? 'Broker pause lifted at ' + s.release.line + '.' : '',
    s.scopeReview ? 'Written instructions reviewed at ' + s.scopeReview.line + '.' : '',
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 1490)
}
