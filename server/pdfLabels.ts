import type { DocumentFile, Mark } from '../domain/model'

/** Equivalence classes for labels only. Values remain verbatim. Deliberately
 * avoid treating a premium, a limit of liability or annual sales as TIV. */
const labels: Record<string, string[]> = {
  Applicant: [
    'Name of applicant',
    'Applicant name',
    'Applicant legal name',
    'Legal name',
    'Name insured',
    'Legal entity',
    'Name of insured',
    'Policyholder',
    'First named insured',
  ],
  'Coverage requested': [
    'Coverage(s) requested',
    'Coverage lines',
    'Lines of insurance',
    'Coverages requested',
    'Requested lines',
    'Requested coverage',
    'Lines applied for',
    'Insurance requested',
    'Lines of business',
  ],
  'Total insured value (USD)': [
    'TIV',
    'TIV USD',
    'TIV (USD)',
    'Total insured value',
    'Total insured values',
    'Total insured values (USD)',
    'Total insurable value',
    'Total property value',
    'Total property values (USD)',
    'Total property value (USD)',
    'Property TIV',
    'Property TIV USD',
    'Property TIV (USD)',
    'Total insured value USD',
    'Total insured value (TIV)',
    'Total value insured',
    'Property value (TIV)',
  ],
  'Proposed effective date': [
    'Effective from',
    'Requested effective date',
    'Effective date',
    'Inception date',
    'Policy effective',
    'Policy effective date',
    'Coverage starts',
    'Proposed inception',
    'Term start',
  ],
  Industry: [
    'Industry type',
    'Nature of business',
    'Industry classification',
    'Business description',
    'Principal activity',
    'Primary business',
    'Description of operations',
    'Main operations',
  ],
  'GL per occurrence': [
    'CGL per occurrence',
    'GL each occurrence',
    'GL limit per occurrence',
    'GL per occurrence (USD)',
    'General liability per occurrence',
    'Liability each occurrence',
    'Liability per occurrence',
    'CGL each occurrence',
    'GL per-occurrence limit',
    'GL occurrence limit',
    'Each occurrence limit (GL)',
    'GL limit (USD)',
  ],
  'Aggregate GL': [
    'General aggregate',
    'GL general aggregate',
    'GL aggregate',
    'CGL aggregate',
    'General liability aggregate',
    'Aggregate limit (GL)',
    'General aggregate (USD)',
  ],
  'Annual sales': [
    'Gross sales',
    'Annual receipts',
    'Annual sales (USD)',
    'Annual revenue',
    'Gross annual revenue',
    'Annual gross sales',
  ],
  Broker: ['Producer', 'Insurance broker', 'Agency name', 'Broker of record', 'Broker name'],
  'Issued on': [
    'Issue date',
    'Report issue date',
    'Valuation issued',
    'Run date',
    'Report issued',
    'Date issued',
    'Generated on',
    'Report date',
    'Report generated',
  ],
  'Policy series': ['Policy number', 'Policy no.', 'Policy #', 'Policy reference'],
  Coverage: ['Lines covered', 'Coverages', 'Covered lines', 'Coverage type', 'Covered lines of business'],
  'Loss history from': [
    'Period start',
    'Period from',
    'From date',
    'History from',
    'Loss period start',
    'Report from',
    'Experience from',
    'Experience begins',
    'Earliest coverage',
  ],
  'Valued through': [
    'Period end',
    'Period through',
    'History end',
    'End of period',
    'Loss period end',
    'Through date',
    'Experience through',
    'Valuation date',
    'As of date',
    'Report through',
  ],
  'Number of claims': [
    'Claim count',
    'Claims count',
    'Loss count',
    'Total number of claims',
    'Total claims',
    'Number of losses',
  ],
  'Paid claims (USD)': [
    'Total paid',
    'Paid to date',
    'Paid amount',
    'Indemnity paid',
    'Amount paid',
    'Paid losses',
    'Total paid (USD)',
    'Paid claims',
  ],
  'Open reserves (USD)': [
    'Outstanding reserves',
    'Outstanding reserve',
    'Total reserves',
    'Open reserves',
    'Reserves outstanding',
    'Reserved',
    'Reserves',
    'Total reserves (USD)',
    'Case reserves',
  ],
  'Total incurred USD': [
    'Total incurred',
    'Incurred to date',
    'Gross incurred',
    'Incurred amount',
    'Total incurred (USD)',
  ],
  'Date of loss': ['Loss date', 'Occurrence date'],
  'Claim status': ['Loss status'],
  Description: ['Cause of loss', 'Loss description'],
}
const normalize = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[:：\s]+$/, '')
    .replace(/\s+/g, ' ')
const lookup = new Map<string, string>()
for (const key of [
  'Named insured',
  'Insured',
  'Lines requested',
  'Business activity',
  'Proposed term',
  'Issued',
  'Scope',
  'History starts',
  'History through',
  'General liability limit (USD)',
  'Paid USD',
  'Outstanding USD',
  ...Object.keys(labels),
]) {
  for (const alias of [key, ...(labels[key] ?? [])]) lookup.set(normalize(alias), key)
}
const titles = ['Commercial insurance application', 'Claims history']
function canonical(s: string) {
  return lookup.get(normalize(s)) ?? titles.find((t) => normalize(s) === normalize(t)) ?? s
}
export function formLabel(text: string) {
  return lookup.get(normalize(text))
}
type Entry = { mark: Mark; key: string; inline?: string }
function parse(mark: Mark): Entry {
  const hit = mark.text.match(/^(.{2,64}?)\s*[:：]\s*(\S.*)$/)
  if (hit && lookup.has(normalize(hit[1]))) return { mark, key: canonical(hit[1]), inline: hit[2].trim() }
  return { mark, key: canonical(mark.text) }
}
const baseline = (m: Mark) => m.y + m.h
/** Pair by coordinates on one page. A PDF content stream may paint the values
 * before the labels. Refuse a missing row or a second competing candidate. */
export function indexForm(fields: Mark[], file: DocumentFile, controls: ReadonlyMap<Mark, Mark> = new Map()) {
  const entries = fields.map(parse)
  const issue = (s: string) => {
    if (!file.problems.includes(s)) file.problems.push(s)
  }
  const has = (key: string) => entries.some((x) => x.key === key)
  const matches = (keys: string[]) => entries.filter((x) => keys.includes(x.key))
  const isLabel = (e: Entry) => lookup.has(normalize(e.key)) || /^Period \d+$/.test(e.key)
  function read(entry: Entry): Mark | undefined {
    if (controls.has(entry.mark)) return controls.get(entry.mark)
    if (entry.inline) return { ...entry.mark, text: entry.inline }
    const m = entry.mark
    if (titles.includes(entry.key)) {
      const below = entries.filter(
        (e) =>
          e.mark.page === m.page &&
          Math.abs(e.mark.x - m.x) < 0.035 &&
          baseline(e.mark) > baseline(m) + 0.012 &&
          baseline(e.mark) < baseline(m) + 0.078 &&
          !isLabel(e),
      )
      below.sort((a, b) => baseline(a.mark) - baseline(b.mark))
      return below[0]?.mark
    }
    const right = entries
      .filter(
        (e) =>
          e.mark.page === m.page &&
          e !== entry &&
          e.mark.x > m.x + m.w - 0.004 &&
          Math.abs(baseline(e.mark) - baseline(m)) < 0.0065,
      )
      .sort((a, b) => a.mark.x - b.mark.x)
    const next = right.findIndex(isLabel)
    const list = right.slice(0, next < 0 ? undefined : next).filter((e) => e.mark.text !== ':')
    if (list.length > 1) {
      // PDF writers may emit the currency symbol separately.
      if (list.length === 2 && /^(?:USD|\$)$/i.test(list[0].key) && /^\d/.test(list[1].key)) {
        const a = list[0].mark,
          b = list[1].mark
        return { ...a, w: b.x + b.w - a.x, text: a.text + ' ' + b.text }
      }
      issue('Multiple values next to ' + entry.key + '. Check the original page.')
      return
    }
    return list[0]?.mark
  }
  function field(key: string, ...keys: string[]) {
    const seen = matches(keys)
    if (seen.length > 1) issue('Several fields labeled ' + keys[0] + '. Verify the current version.')
    if (!seen.length) return ''
    const mark = read(seen[0])
    if (!mark) return ''
    file.marks[key] = mark
    return mark.text
  }
  function insured(...keys: string[]) {
    const explicit = matches(keys.filter((k) => !titles.includes(k)))
    const seen = explicit.length ? explicit : matches(keys)
    const marks = seen.map(read)
    if (!marks.length || !marks[0]) return ''
    const name = marks[0].text
    if (!marks.every((m) => m && normalize(m.text) === normalize(name)))
      issue('The insured name differs across pages.')
    file.marks.insured = marks[0]
    return name
  }
  // A conflicting note with a dollar value is not interchangeable with a row.
  for (const e of entries) {
    const t = e.mark.text
    if (
      /\b(?:TIV|total (?:insured|property|insurable) values?)\b.{0,60}(?:[$€£¥]|\d{4,}|\b(?:usd|cad|eur|gbp)\s*\d)/i.test(
        t,
      ) &&
      !e.inline &&
      !isLabel(e)
    )
      issue(
        'An additional valuation appears outside the recognized form fields. Check page ' + e.mark.page + '.',
      )
    if (
      /\b(?:all (?:amounts|values|figures)|amounts|figures|currency|values)\s*(?::|in|are (?:stated |shown |reported )?in)\s*(?:USD )?(?:thousands|millions|000s|CAD|EUR|GBP|JPY)\b/i.test(
        t,
      )
    )
      issue('Confirm the units and currency on page ' + e.mark.page + '. Only whole USD is accepted.')
  }
  return { has, field, names: insured }
}

const dateParts = (month: string, day: string, year: string) =>
  [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-')
/** US dates are a stated assumption for this US-only pilot. The source stays visible. */
export function isoUS(text: string) {
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (us) return dateParts(us[1], us[2], us[3])
  const words = text.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/)
  if (words) {
    const months =
      'january february march april may june july august september october november december'.split(' ')
    const num = months.findIndex(
      (m) => words[1].toLowerCase() === m || words[1].toLowerCase() === m.slice(0, 3),
    )
    if (num >= 0) return dateParts(String(num + 1), words[2], words[3])
  }
  return text
}
