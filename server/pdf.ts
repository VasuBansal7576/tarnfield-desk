import { getDocumentProxy } from 'unpdf'
import { type Mark, type DocumentFile, type Coverage, requireThat } from '../domain/model'

function currency(text: string) {
  if (!/^\$(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(text)) return null
  const n = Number(text.slice(1).replaceAll(',', ''))
  return Number.isSafeInteger(n) ? n : null
}
function covers(text: string): Coverage[] {
  if (['Property and general liability', 'Property and GL'].includes(text)) return ['Property', 'GL']
  if (['Property', 'Property only'].includes(text)) return ['Property']
  if (
    ['GL', 'GL only', 'General liability', 'General liability only', 'General liability (GL) only'].includes(
      text,
    )
  )
    return ['GL']
  return []
}
export function dateOK(s: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(s)) return false
  const d = Date.parse(s + 'T00:00:00Z')
  return Number.isFinite(d) && new Date(d).toISOString().slice(0, 10) === s
}

export async function readPDF(bytes: Uint8Array, file: DocumentFile) {
  requireThat(new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-', 'The file is not a PDF.')
  const doc = await getDocumentProxy(new Uint8Array(bytes), {
    isEvalSupported: false,
    useSystemFonts: true,
    stopAtErrors: true,
    useWasm: false,
  } as Parameters<typeof getDocumentProxy>[1])
  const fields: Mark[] = []
  try {
    requireThat(
      doc.numPages >= 1 && doc.numPages <= 12,
      'Review this document manually. It exceeds the twelve-page limit.',
    )
    file.pages = doc.numPages
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const box = page.getViewport({ scale: 1 })
      requireThat(!page.rotate, 'Review the rotated page manually.')
      const text = await page.getTextContent()
      requireThat(text.items.length <= 2000, 'This PDF has too many text elements.')
      const start = fields.length
      for (const item of text.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [x, y] = box.convertToViewportPoint(item.transform[4], item.transform[5])
        fields.push({
          text: item.str.trim(),
          page: n,
          x: x / box.width,
          y: (y - item.height) / box.height,
          w: item.width / box.width,
          h: item.height / box.height,
        })
      }
      requireThat(
        fields.length > start,
        'No readable text on page ' + n + '. Ask for a text PDF or verify the scan manually.',
      )
      const operators = await page.getOperatorList()
      // Standard PDF.js image paint operations. Mixed scan/text forms require visual review.
      if (operators.fnArray.some((v: number) => [82, 83, 84, 85, 86, 87, 88, 89, 90].includes(v)))
        file.problems.push(
          'Page ' + n + ' includes image content. Obtain a text-only copy for automated review.',
        )
      page.cleanup()
    }
  } finally {
    await doc.cleanup().catch(() => {})
    await doc.loadingTask?.destroy().catch(() => {})
  }
  const at = (label: string) => fields.findIndex((f) => f.text === label)
  const has = (label: string) => at(label) >= 0
  function field(key: string, ...labels: string[]) {
    const seen = fields.flatMap((f, i) => (labels.includes(f.text) ? [i] : []))
    if (seen.length > 1)
      file.problems.push('Several fields labeled ' + labels[0] + '. Verify the current version.')
    if (!seen.length) return ''
    const text = fields[seen[0] + 1],
      label = fields[seen[0]]
    if (!text || label.page !== text.page) return ''
    file.marks[key] = text
    return text.text
  }
  function names(...labels: string[]) {
    const all = fields.flatMap((m, i) => (labels.includes(m.text) && fields[i + 1] ? [fields[i + 1]] : []))
    if (!all.length) return ''
    if (!all.every((m) => m.text === all[0].text))
      file.problems.push('The insured name differs across pages.')
    file.marks.insured = all[0]
    return all[0].text
  }
  if (has('Commercial insurance application') || (has('Applicant') && has('Lines requested'))) {
    file.kind = 'application'
    file.insured = names('Commercial insurance application', 'Applicant', 'Named insured')
    const value = currency(field('value', 'Total insured value (USD)'))
    const requested = covers(field('lines', 'Coverage requested', 'Lines requested'))
    const term = field('term', 'Proposed effective date', 'Proposed term')
    const industry = field('industry', 'Business activity', 'Industry')
    const broker = field('broker', 'Broker')
    const gl = currency(field('gl', 'General liability limit (USD)', 'GL per occurrence'))
    const aggregate = currency(field('aggregate', 'Aggregate GL'))
    const sales = currency(field('sales', 'Annual sales'))
    file.application = { term, industry, value, broker, lines: requested, gl, aggregate, sales }
    if (requested.length === 0) file.problems.push('Check the lines of business requested.')
    if (requested.includes('GL') && (!gl || (file.marks.aggregate && !aggregate)))
      file.problems.push('Confirm the general liability limits.')
    if (!term || (!dateOK(term) && !/^\d\d\/\d\d\/\d\d to \d\d\/\d\d\/\d\d$/.test(term)))
      file.problems.push('Confirm the proposed policy term.')
    for (const f of fields.filter((f) => /\bsite\s+\d+/i.test(f.text))) {
      const label = f.text.match(/^(.+)\s+\/\s+site\s+(\d+)$/i)
      const key = 'allocation' + (label?.[2] || '')
      const limit = currency(field(key, f.text))
      if (!label || !limit) {
        file.problems.push('Check the individual site limits on this application.')
        continue
      }
      file.application.allocations ??= []
      file.application.allocations.push({ name: label[1], site: label[2], field: key, value: limit })
    }
  } else if (has('Claims history') || (has('Issued') && has('Scope'))) {
    file.kind = 'history'
    file.insured = names('Claims history', 'Insured')
    const issued = field('issued', 'Issued on', 'Issued')
    const policy = fields[at('Policy series') + 1]?.text
    const lines = covers(field('lines', 'Coverage', 'Scope'))
    const spans: [string, string][] = []
    if (has('Loss history from') || has('History starts')) {
      spans.push([
        field('start', 'Loss history from', 'History starts'),
        field('end', 'Valued through', 'History through'),
      ])
    } else {
      for (const f of fields.filter((m) => /^Period \d+$/.test(m.text))) {
        const s = field('period' + (spans.length + 1), f.text).split(' through ')
        spans.push([s[0], s[1] || ''])
      }
      if (file.marks.period1) {
        file.marks.start = file.marks.period1
        file.marks.end = file.marks['period' + spans.length]
      }
    }
    if (
      !dateOK(issued) ||
      !spans.length ||
      spans.some(([a, b]) => !dateOK(a) || !dateOK(b) || a >= b || b > issued)
    )
      file.problems.push('Invalid or incomplete claims dates. Check the carrier report.')
    const description = field('description', 'Description'),
      status = field('status', 'Claim status')
    const date = field('date', 'Date of loss')
    let claims: number | null = null,
      incurred: number | null = null
    if (has('Number of claims')) {
      const n = field('claims', 'Number of claims')
      claims = /^\d{1,5}$/.test(n) ? Number(n) : null
      const paid = currency(field('paid', 'Paid claims (USD)')),
        reserve = currency(field('reserve', 'Open reserves (USD)'))
      if (paid !== null && reserve !== null) incurred = paid + reserve
    } else if (has('Total incurred USD')) {
      claims = 1
      incurred = currency(field('incurred', 'Total incurred USD'))
      const paid = currency(field('paid', 'Paid USD')),
        reserve = currency(field('reserve', 'Outstanding USD'))
      if (incurred === null || paid === null || reserve === null || paid + reserve !== incurred)
        file.problems.push('Reconcile the claim total with payments and reserves.')
      file.marks.claims = file.marks.incurred
    } else {
      const none = fields.find((f) => f.text === 'No claims reported for the periods and lines shown above.')
      if (none) {
        claims = 0
        incurred = 0
        file.marks.claims = none
      }
    }
    if (claims === null || incurred === null || (!claims && incurred !== 0))
      file.problems.push('Confirm the number and value of claims.')
    file.history = {
      issued,
      lines,
      spans,
      status,
      date,
      description,
      claims,
      incurred,
      policy: has('Policy series') ? policy : '',
    }
  } else {
    file.problems.push('This PDF layout needs manual review. Request a supported form.')
  }
  if (file.kind !== 'unsupported' && !file.insured) file.problems.push('The named insured is missing.')
}
