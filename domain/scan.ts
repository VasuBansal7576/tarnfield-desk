import {
  activeFiles,
  requireThat,
  usd,
  type DocumentFile,
  type ScanInput,
  type ScanRow,
  type Submission,
  type Site,
} from './model'

export const SCAN_ENGINE = 'Tesseract.js 7 · English · application and schedule v1'
export const SCAN_MINIMUM = 85
export const SCALE = 2.4
export function scanCandidates(s: Submission) {
  const files = activeFiles(s)
  const pair = files.filter(
    (f) => f.imageOnly && f.kind === 'unsupported' && f.type === 'pdf' && f.pages === 2,
  )
  if (
    s.stage !== 'review' ||
    s.owner !== 'assistant' ||
    s.verification ||
    pair.length !== 2 ||
    pair[0].mail !== pair[1].mail ||
    files.some((f) => !pair.includes(f) && f.kind !== 'history')
  )
    return []
  return pair
}
export function hasScans(s: Submission) {
  return activeFiles(s).some((f) => f.scan)
}

// These are proposed human transcriptions. Even a high OCR score never signs off a fact.
function date(input: string) {
  const m = input.match(/^(\d\d)\/(\d\d)\/(?:20)?(\d\d)$/)
  requireThat(m, 'A date in the scans is unclear.')
  const day = '20' + m[3] + '-' + m[1] + '-' + m[2]
  const parsed = Date.parse(day + 'T00:00Z')
  requireThat(
    Number.isFinite(parsed) && new Date(parsed).toISOString().startsWith(day),
    'Invalid date in a scanned row.',
  )
  return day
}
function dollars(text: string, allowZero = false) {
  const hit = /^\$\s*((?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*|0))(?:\.00)?$/.exec(text)
  const n = hit ? Number(hit[1].replaceAll(',', '')) : NaN
  requireThat(
    Number.isSafeInteger(n) && n >= (allowZero ? 0 : 1),
    'Read the amounts manually. The scan needs clear whole dollar figures.',
  )
  return n
}
function sameName(values: string[]) {
  requireThat(
    values.every(
      (v) => v.trim().toLowerCase() === values[0].toLowerCase() && /^[a-z][a-z0-9 &.,'()-]{2,95}$/i.test(v),
    ),
    'The applicant names on all four pages must agree.',
  )
  return values[0]
}
const titles = {
  application:
    /^(?:New business application|Commercial insurance application|Property and liability application)$/i,
  schedule: /^(?:Property schedule|Schedule of values|Location schedule)$/i,
}
function identify(rows: ScanRow[]) {
  const kinds = (['application', 'schedule'] as const).filter((k) =>
    rows.some((r) => r.page === 1 && titles[k].test(r.text)),
  )
  requireThat(
    kinds.length === 1,
    'This layout needs manual review. A recognizable application and location schedule are required.',
  )
  return kinds[0]
}
// An uncertain currency abbreviation can go to the reader if a second,
// unconstrained crop yields a supported code. Never auto-replace digits,
// a legible foreign currency, or another row. Preserve both original readings.
export function fuzzyCurrency(row: ScanRow) {
  const code = /^Currency\s*:?\s+([A-Za-z]{2,4})$/i.exec(row.text)?.[1]
  return (
    !!code &&
    row.page === 1 &&
    row.confidence < SCAN_MINIMUM &&
    (code.length !== 3 || code.toUpperCase() === 'USD')
  )
}
export function currencyChallenge(files: ScanInput[]) {
  const options = files.flatMap((file) => file.rows.filter(fuzzyCurrency).map((row) => ({ file, row })))
  if (options.length !== 1) return
  const spot = options[0]
  if (!spot.row.closer || !/^Currency\s*:?\s+USD$/i.test(spot.row.closer.text)) return
  return spot
}
function parseFile(file: DocumentFile, input: ScanInput) {
  const kind = identify(input.rows)
  const extra = currencyChallenge([input])
  if (extra)
    requireThat(
      input.keyedCurrency === 'USD' && kind === 'schedule',
      'Read the currency code directly from the original schedule before using these figures.',
    )
  else requireThat(!input.keyedCurrency, 'A clear currency row cannot be overridden.')
  const rows = input.rows.map((r) =>
    r === extra?.row ? { ...r, text: 'Currency ' + input.keyedCurrency } : r,
  )
  const doc: DocumentFile = { ...file, marks: {}, kind, problems: [] }
  function page(n: number) {
    const pageRows = rows.filter((r) => r.page === n)
    requireThat(pageRows.length >= 4, 'One or more pages could not be read. Check both pages of each PDF.')
    const label = file.name + ' · page ' + n + '. '
    let prev = 0
    const pending = new Set<ScanRow>()
    for (const row of pageRows) {
      requireThat(
        row.x >= 0 &&
          row.w > 0 &&
          row.y > prev &&
          row.h > 0 &&
          row.x + row.w <= 1.00001 &&
          row.y + row.h <= 1.00001,
        label + 'The rows overlap or have invalid page positions.',
      )
      prev = row.y + row.h * 0.65
      // Ignore letterhead and page numbering only in their expected margins.
      if (
        row.y < 0.06 &&
        /^[A-Z][A-Z &'.-]+ (?:AGENCY|PARTNERS|INSURANCE|BROKERAGE|GROUP|ASSOCIATES)$/i.test(row.text)
      )
        continue
      if (
        row.y > 0.89 &&
        /^(?:[a-z /-]{1,60}\s)?(?:page )?\d\s*(?:[o0]f|\/)\s*\d$/i.test(row.text) &&
        !/(?:limit|value|premium|omit|void|cancel|amend|draft|supersed|exclu)/i.test(row.text)
      )
        continue
      requireThat(
        row.confidence >= SCAN_MINIMUM || (extra && extra.row.y === row.y && row.page === 1),
        label + 'Low recognition score. Compare the original in manual review.',
      )
      pending.add(row)
    }
    function take(field: string, pattern: RegExp, display: string) {
      const found = [...pending].filter((r) => pattern.test(r.text))
      requireThat(found.length === 1, label + 'Expected one unambiguous ' + display + ' row.')
      const row = found[0]
      pending.delete(row)
      const value = row.text.match(pattern)?.[1]?.trim() ?? row.text
      if (field) doc.marks[field] = { ...row, text: value }
      return value
    }
    take('', titles[kind], 'document title')
    function finish() {
      const extra = [...pending].map((r) => r.text).join(' ')
      requireThat(
        !extra ||
          /^Please see the attached property and limits section\. Values apply to this policy term only\.$/i.test(
            extra,
          ),
        label + 'There is an unrecognized row. Check the original before using this document.',
      )
    }
    return { take, finish, pending, label }
  }
  const first = page(1),
    second = page(2)
  if (kind === 'application') {
    const insured = first.take('insured', /^(?:Applicant|Named insured)\s*:?\s+(.+)$/i, 'applicant')
    const name = second.take('insured2', /^(?:Named insured|Applicant)\s*:?\s+(.+)$/i, 'named insured')
    doc.insured = sameName([insured, name])
    const industry = first.take(
      'industry',
      /^(?:Business activity|Industry)\s*:?\s+([a-z][a-z &-]{2,55})$/i,
      'industry',
    )
    first.take(
      'lines',
      /^(?:Lines requested|Coverage requested)\s*:?\s+(Property\s*(?:and|\+|&|\/)\s*(?:GL|General Liability))$/i,
      'coverage',
    )
    const term = first.take('term', /^(?:Proposed term|Policy period)\s*:?\s+([\d/]+ to [\d/]+)$/i, 'term')
    const [start, end] = term.split(/ to /i).map(date)
    requireThat(start < end, 'Check the proposed dates on the application.')
    const sales = dollars(first.take('sales', /^Annual sales\s*:?\s+(.+)$/i, 'annual sales'))
    const gl = dollars(second.take('gl', /^GL per occurrence\s*:?\s+(.+)$/i, 'liability limit'))
    const aggregate = dollars(
      second.take('aggregate', /^(?:Aggregate GL|GL aggregate)\s*:?\s+(.+)$/i, 'GL aggregate'),
    )
    requireThat(gl <= aggregate, 'The liability limits need review.')
    const value = dollars(
      second.take('value', /^Total insured value(?: \(USD\))?\s*:?\s+(.+)$/i, 'insured value'),
    )
    second.take('basis', /^(?:Basis|Valuation)\s*:?\s+(Replacement cost)$/i, 'valuation basis')
    const signed = second.take(
      'signed',
      /^(?:Application status\s*:?\s+)?Signed\s+([\d/]+)$/i,
      'signature date',
    )
    requireThat(date(signed) <= start, 'The signature is dated after the proposed start.')
    doc.application = {
      term: start + ' to ' + end,
      lines: ['Property', 'GL'],
      industry: /^(wholesale|retail) trade$/i.test(industry)
        ? industry[0].toUpperCase() + industry.slice(1).toLowerCase()
        : industry,
      value,
      broker: '',
      gl,
      aggregate,
      sales,
    }
  } else {
    second.take('', /^(?:Scheduled locations|Insured locations)$/i, 'locations section')
    doc.insured = sameName([
      first.take('insured', /^(?:Client|Insured)\s*:?\s+(.+)$/i, 'client'),
      second.take('insured2', /^(?:Client|Insured)\s*:?\s+(.+)$/i, 'client'),
    ])
    first.take('term', /^Term\s*:?\s+(\d{4}\s*\/\s*(?:20)?\d\d)$/i, 'policy years')
    first.take('currency', /^Currency\s*:?\s+(US dollars|USD)$/i, 'USD currency')
    dollars(first.take('premium', /^Expiring premium\s*:?\s+(.+)$/i, 'expiring premium'))
    const totalRef = 'Property total'
    const printed = dollars(
      second.take(totalRef, /^(?:Property total|Total property value)\s*:?\s+(.+)$/i, 'property total'),
    )
    const sites: Site[] = []
    const parts = [...second.pending]
    requireThat(
      parts.length > 0 && parts.length % 2 === 0 && parts.length <= 20,
      'Every location needs an address and a component row.',
    )
    for (let i = 0; i < parts.length; i += 2) {
      const spot = parts[i],
        values = parts[i + 1]
      const location = spot.text.match(
        /^([A-Z0-9 -]{1,24}?)\s*\/\s*([a-z][a-z -]{1,25})\s+(\d+[A-Za-z0-9 .'-]+, [A-Za-z .'-]+?)\s+([A-Z]{2})$/i,
      )
      const amounts = values.text.match(
        /^Building\s*\+\s*(?:stock|contents)\s+(\$[\d.,]+)\s*\+\s*(\$[\d.,]+)$/i,
      )
      requireThat(
        location && amounts && spot.y < values.y && values.y < doc.marks[totalRef].y,
        'A location or building and stock row is incomplete.',
      )
      const [, id, type, address, state] = location
      const building = dollars(amounts[1])
      const contents = dollars(amounts[2], true)
      const amount = building + contents
      requireThat(
        Number.isSafeInteger(amount) &&
          !sites.some(
            (r) =>
              r.id.toLowerCase() === id.toLowerCase() || r.address.toLowerCase() === address.toLowerCase(),
          ),
        'Duplicate or invalid site in the scan.',
      )
      const cell = id + ' values'
      const buildCell = id + ' location'
      doc.marks[cell] = values
      doc.marks[buildCell] = spot
      const construction = type[0].toUpperCase() + type.slice(1).toLowerCase()
      sites.push({
        id,
        address,
        state: state.toUpperCase(),
        construction,
        amount,
        cell,
        stateCell: buildCell,
        buildCell,
        fields: { building: { amount: building, cell }, contents: { amount: contents, cell } },
      })
      second.pending.delete(spot)
      second.pending.delete(values)
    }
    const total = sites.reduce((sum, site) => sum + site.amount!, 0)
    requireThat(
      printed === total,
      'Location components add up to ' +
        usd(total) +
        ' but the schedule shows ' +
        usd(printed) +
        '. Request a corrected copy.',
    )
    doc.sheet = {
      title: 'Location schedule · p. 2',
      factor: 1,
      total,
      printed,
      totalRef,
      sites,
      rows: [],
      extraSheets: [],
    }
  }
  first.finish()
  second.finish()
  return doc
}
export function readScans(s: Submission, files: ScanInput[]) {
  const options = scanCandidates(s)
  requireThat(
    files.length === 2 &&
      options.length === 2 &&
      files[0].id !== files[1].id &&
      options.every((f) => files.some((x) => x.id === f.id)),
    'The two original scans are required. Reopen the current attachments.',
  )
  const proposals = options.map((f) =>
    parseFile(
      f,
      files.find((x) => x.id === f.id)!,
    ),
  )
  const form = proposals.find((f) => f.application),
    grid = proposals.find((f) => f.sheet)
  requireThat(form?.application && grid?.sheet, 'One application and one schedule are required.')
  sameName([form.insured, grid.insured])
  const term = grid.marks.term.text.split('/').map((x) => x.trim())
  const [start, end] = form.application.term.split(' to ')
  requireThat(
    term[0] === start.slice(0, 4) && term[1].slice(-2) === end.slice(2, 4),
    'The scanned schedule and application have different policy years.',
  )
  // Each source reconciles internally. If the originals disagree the normal
  // conflict workflow must still ask the broker before any handoff.
  return { form, grid }
}
