import { unzipSync, strFromU8 } from 'fflate'
import { scheduleHeader, supportedSum } from './headers'
import { XMLParser } from 'fast-xml-parser'
import { type DocumentFile, type Cell, type Site, type Sheet, requireThat, usd } from '../domain/model'

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  trimValues: false,
  processEntities: false,
  allowBooleanAttributes: false,
})
const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v])
function plain(raw: unknown): string {
  return String(raw ?? '').replace(
    /&(amp|lt|gt|apos|quot);/g,
    (_, k: string) => ({ amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' })[k] || '',
  )
}
type Rich = { t?: string | { '#text': string }; r?: Rich[] }
function stringValue(node?: Rich): string {
  if (!node) return ''
  if (node.r) return list(node.r).map(stringValue).join('')
  return plain(typeof node.t === 'object' ? node.t['#text'] : node.t)
}
function money(s: string, multiply: number): number | null {
  if (!/^\d{1,15}(?:\.\d+)?$/.test(s)) return null
  const [a, b = ''] = s.split('.'),
    spots = multiply === 1000 ? 3 : 0
  if (/[1-9]/.test(b.slice(spots))) return null
  const n = Number(a + b.slice(0, spots).padEnd(spots, '0'))
  return Number.isSafeInteger(n) ? n : null
}
export function readWorkbook(bytes: Uint8Array, file: DocumentFile) {
  let entries = 0,
    totalSize = 0
  requireThat(bytes[0] === 80 && bytes[1] === 75, 'A valid XLSX workbook is required.')
  const files = unzipSync(bytes, {
    filter: (e) => {
      entries++
      totalSize += e.originalSize
      requireThat(
        entries <= 125 && totalSize <= 6_000_000 && e.originalSize <= 2_000_000,
        'Workbook too large to inspect.',
      )
      requireThat(
        !e.name.includes('..') &&
          !/vbaProject|externalLinks|embeddings|connections|macrosheets|\.bin$/i.test(e.name),
        'Active or linked content needs manual review.',
      )
      return /^(xl\/(worksheets\/sheet\d+\.xml|sharedStrings.xml|workbook.xml|_rels\/workbook.xml.rels))$/.test(
        e.name,
      )
    },
  })
  const parse = (key: string) => {
    requireThat(files[key] && files[key].length <= 2_000_000, 'Incomplete spreadsheet.')
    const text = strFromU8(files[key])
    requireThat(
      !/<!DOCTYPE|<!ENTITY|__proto__|<\s*(?:constructor|prototype)\b/i.test(text),
      'Unsupported XML declaration.',
    )
    return xml.parse(text)
  }
  const sheets = list(parse('xl/workbook.xml').workbook?.sheets?.sheet)
  const current = sheets.filter((t) => t['@name'] !== 'Expiring 2026')
  requireThat(
    current.length === 1 && sheets.length <= 2,
    'The workbook has multiple or missing tabs. Request a single current schedule.',
  )
  const tab = current[0]
  const getSheet = (t: Record<string, string>) => {
    requireThat(!t['@state'] || t['@state'] === 'visible', 'A hidden tab needs manual review.')
    const path = list(parse('xl/_rels/workbook.xml.rels').Relationships?.Relationship).find(
      (l) => l['@Id'] === t['@r:id'] && l['@Type']?.endsWith('/worksheet'),
    )?.['@Target']
    requireThat(
      typeof path === 'string' && /^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(path),
      'Cannot identify a current worksheet.',
    )
    return parse(path.startsWith('/') ? path.slice(1) : 'xl/' + path).worksheet
  }
  const sheet = getSheet(tab)
  requireThat(sheet?.sheetData, 'Missing worksheet data.')
  const hidden = (v: Record<string, string>) => ['true', '1'].includes(v['@hidden'])
  requireThat(!list(sheet.cols?.col).some(hidden), 'Hidden columns require a manual check.')
  const texts: string[] = files['xl/sharedStrings.xml']
    ? list<Rich>(parse('xl/sharedStrings.xml').sst.si).map(stringValue)
    : []
  const extraSheets: string[] = []
  for (const previous of sheets.filter((t) => t !== tab)) {
    const old = getSheet(previous)
    const oldRows = list(old?.sheetData?.row)
    const oldCells = oldRows.flatMap((row) => list(row.c))
    requireThat(
      !oldRows.some(hidden) &&
        !list(old.cols?.col).some(hidden) &&
        oldCells.length === 6 &&
        oldCells.every((c) => !c.f) &&
        oldCells[0]['@r'] === 'A1' &&
        texts[Number(oldCells[0].v)] === 'Expired locations' &&
        oldCells[1]['@r'] === 'B1' &&
        texts[Number(oldCells[1].v)] === 'Prior term only',
      'An extra worksheet needs review. Request a single current schedule.',
    )
    extraSheets.push(previous['@name'])
  }
  const cells = new Map<string, Cell>(),
    numeric = new Set<string>()
  const rows: Cell[][] = []
  for (const row of list(sheet.sheetData.row)) {
    requireThat(!hidden(row), 'A hidden location row needs manual review.')
    const n = Number(row['@r'])
    requireThat(Number.isInteger(n) && n >= 1 && n <= 250 && !rows[n - 1], 'Unexpected row number.')
    const line: Cell[] = []
    for (const entry of list(row.c)) {
      const r = String(entry['@r'] ?? '')
      requireThat(
        /^[A-Z]\d+$/.test(r) && Number(r.slice(1)) === n && !cells.has(r),
        'Unexpected or duplicate cell reference.',
      )
      const kind = entry['@t'] || 'n'
      let value =
        kind === 's' ? texts[Number(entry.v)] : kind === 'inlineStr' ? stringValue(entry.is) : plain(entry.v)
      if (typeof value !== 'string' || value.length > 500) throw new Error('Unsupported cell text.')
      value = value.trim()
      const formula = typeof entry.f === 'object' ? entry.f?.['#text'] : entry.f
      requireThat(
        entry.f === undefined || (typeof formula === 'string' && formula.length <= 150),
        'Unsupported formula.',
      )
      const cell = { r, value, ...(formula ? { formula: '=' + formula } : {}) }
      if (kind === 'n' && entry.v !== undefined) numeric.add(r)
      line[r.charCodeAt(0) - 65] = cell
      cells.set(r, cell)
    }
    rows[n - 1] = line
  }
  requireThat(cells.size <= 1600 && rows.length >= 3, 'Workbook layout is not supported.')
  const { index, hasParts, col, insured, scale, width, columns, renewal } = scheduleHeader(rows)
  file.insured = insured
  const start = index + 2
  const sites: Site[] = []
  const history: { id: string; cell: string; amount: number }[] = []
  const allowedFormulas = new Set<string>()
  const issue = (s: string) => {
    if (!file.problems.includes(s)) file.problems.push(s)
  }
  const readMoney = (ref: string) => (numeric.has(ref) ? money(cells.get(ref)?.value || '', scale) : null)
  let totalRef = '',
    printed: number | null = null,
    finished = false
  for (let n = start; n <= rows.length; n++) {
    if (!rows[n - 1]?.some((c) => c?.value || c?.formula)) continue
    const ref = (h: string) => col(h) + n
    const val = (h: string) => cells.get(ref(h))?.value || ''
    if (
      !hasParts &&
      rows[n - 1].filter((c) => c?.value).length === 1 &&
      cells.get('A' + n)?.value === 'Synthetic document for demonstration only'
    )
      continue
    if (
      finished &&
      rows[n - 1].filter((c) => c?.value).length === 1 &&
      /^.{0,100}\bsee email for inclusion\.?$/i.test(cells.get('A' + n)?.value || '') &&
      sites.some((t) => t.scope === 'See email')
    ) {
      continue // Non-numeric instruction displayed with the sheet. The site still requires a human scope check.
    }
    if (finished || n !== start + sites.length) {
      issue('Check additional rows outside the location table.')
      continue
    }
    if (rows[n - 1].some((c) => c?.value && !columns.has(c.r[0])))
      issue('Check additional information beside the table at row ' + n + '.')
    const street = hasParts ? 'Risk address' : 'Street and city'
    const cell = ref(hasParts ? 'Location total' : 'Insured value')
    if (
      !hasParts &&
      /^(?:grand total|total across sites|total|total insured value|total tiv|scheduled total|portfolio tiv)$/i.test(
        val(street),
      ) &&
      !val('Site')
    ) {
      if (
        rows[n - 1].some(
          (c) =>
            c?.value &&
            c.r !== cell &&
            c.r !== ref(street) &&
            !(renewal && c.r === ref('Prior period value')),
        )
      )
        issue('Additional cells in the total row require verification.')
      finished = true
      totalRef = cell
      printed = readMoney(cell)
      continue
    }
    if (hasParts && val(street) === 'Scheduled property total') {
      finished = true
      totalRef = cell
      printed = readMoney(cell)
      allowedFormulas.add(cell)
      continue
    }
    const id = val(hasParts ? 'Loc / bldg' : 'Site'),
      address = val(street),
      stateKey = hasParts ? 'ST' : 'State'
    requireThat(
      id && address && !sites.some((v) => v.id === id),
      'A site ID or address is missing or repeated.',
    )
    const location: Site = {
      id,
      address,
      state: val(stateKey).toUpperCase(),
      construction: /^(steel|masonry)$/i.test(val('Construction'))
        ? val('Construction')[0].toUpperCase() + val('Construction').slice(1).toLowerCase()
        : val('Construction'),
      amount: readMoney(cell),
      cell,
      stateCell: ref(stateKey),
      buildCell: ref('Construction'),
    }
    if (hasParts) {
      const columns = ['Building', 'Contents', 'Business income']
      const refs = columns.map(ref)
      const amounts = refs.map(readMoney)
      if (cells.get(refs[0])?.value === 'Excluded' && !cells.get(refs[0])?.formula) {
        location.excludedBuilding = refs[0]
        amounts[0] = 0
      }
      location.scope = val('Included?')
      location.scopeCell = ref('Included?')
      if (!['Current', 'See email'].includes(location.scope))
        issue('Confirm inclusion of location ' + id + ' with the broker.')
      allowedFormulas.add(cell)
      if (amounts.every((x) => x !== null)) {
        const gross = amounts.reduce((x, y) => x + y, 0)
        if (gross !== location.amount || cells.get(cell)?.formula !== '=SUM(' + refs.join(',') + ')')
          issue('Check the formula and components at ' + cell + '.')
        location.amount = Number.isSafeInteger(gross) ? gross : null
        location.fields = {
          building: { cell: refs[0], amount: amounts[0] },
          contents: { cell: refs[1], amount: amounts[1] },
          income: { cell: refs[2], amount: amounts[2] },
          whole: { cell, amount: gross },
        }
      } else location.amount = null
    }
    if (renewal) {
      const prior = ref('Prior period value')
      const amount = readMoney(prior)
      requireThat(
        amount && amount > 0 && !cells.get(prior)?.formula,
        'Verify each expiring location value and provide a values-only schedule.',
      )
      history.push({ id, cell: prior, amount })
    }
    sites.push(location)
  }
  requireThat(
    sites.length > 0 && sites.length <= 80,
    'Request a schedule with between one and 80 named locations.',
  )
  const sum = sites.reduce((v, r) => v + (r.amount ?? 0), 0)
  const total =
    sites.every((r) => r.amount !== null && r.amount > 0) && Number.isSafeInteger(sum) ? sum : null
  let optionalLastSite: Sheet['optionalLastSite']
  if (hasParts) {
    const expected = '=SUM(' + sites[0].cell + ':' + sites.at(-1)!.cell + ')'
    const last = sites.at(-1)!
    if (
      sites.length >= 2 &&
      last.scope === 'See email' &&
      sites.slice(0, -1).every((t) => t.scope === 'Current') &&
      total &&
      last.amount &&
      printed === total - last.amount &&
      cells.get(totalRef)?.formula === '=SUM(' + sites[0].cell + ':' + sites.at(-2)!.cell + ')'
    ) {
      optionalLastSite = { id: last.id, sum: printed }
    } else if (!totalRef || cells.get(totalRef)?.formula !== expected || total === null || printed !== total)
      issue(
        'At ' +
          (totalRef || 'the total') +
          ', the sheet shows ' +
          usd(printed) +
          ' while all rows add to ' +
          usd(total) +
          '. Check inclusion and the formula range.',
      )
  } else if (totalRef) {
    if (supportedSum(cells.get(totalRef)?.formula, sites[0].cell, sites.at(-1)!.cell))
      allowedFormulas.add(totalRef)
    if (printed === null || printed !== total)
      issue('Check the displayed total at ' + totalRef + ' against the individual sites.')
  } else totalRef = sites[0].cell + (sites.length > 1 ? ':' + sites.at(-1)!.cell : '')
  let periods: Sheet['renewal']
  if (renewal) {
    const priorTotal = history.reduce((sum, r) => sum + r.amount, 0)
    const priorCell = renewal.prior.header[0] + totalRef.slice(1)
    requireThat(
      finished && !!total && Number.isSafeInteger(priorTotal) && priorTotal === readMoney(priorCell),
      'Reconcile both printed totals and individual rows for the two policy years.',
    )
    const formula = cells.get(priorCell)?.formula
    if (formula)
      requireThat(
        supportedSum(formula, history[0].cell, history.at(-1)!.cell),
        'The expiring total must sum every location in its own column.',
      )
    allowedFormulas.add(priorCell)
    periods = { ...renewal, prior: { ...renewal.prior, total: priorTotal, totalRef: priorCell }, history }
  }
  if ([...cells.values()].some((c) => c.formula && !allowedFormulas.has(c.r)))
    issue('Unexpected formula outside supported totals. Request a values-only copy.')
  file.sheet = {
    title: plain(tab['@name']),
    ...(periods ? { renewal: periods } : {}),
    factor: scale,
    sites,
    total,
    printed,
    totalRef,
    extraSheets,
    optionalLastSite,
    rows: Array.from({ length: rows.length }, (_, i) =>
      Array.from(
        { length: Math.max(width, rows[i]?.length ?? 0) },
        (_, j) => rows[i]?.[j] || { r: String.fromCharCode(65 + j) + (i + 1), value: '' },
      ),
    ),
  }
  file.kind = 'schedule'
}
