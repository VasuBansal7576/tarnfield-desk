import { getDocumentProxy } from 'unpdf'
import { bindFields, inspectRemainder, type TextBoxes } from './pdfFields'
import { indexForm, isoUS } from './pdfLabels'
import { type Mark, type DocumentFile, type Coverage, requireThat } from '../domain/model'

function currency(text: string) {
  const hit = text.match(/^(?:(?:USD\s*|US\s*)?\$\s*|USD\s+)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.00)?(?:\s+USD)?$/i)
  if (!hit || !/(?:\$|USD)/i.test(text)) return null
  const value = Number(hit[1].replaceAll(',', ''))
  return Number.isSafeInteger(value) ? value : null
}
function covers(text: string): Coverage[] {
  const norm = text
    .toLowerCase()
    .replace(/\bcommercial /g, '')
    .replace(/\s*\(gl\)/g, '')
    .replace(/\s+only$/, '')
    .replace(/\bgeneral liability\b/g, 'gl')
  const parts = norm.split(/\s*(?:\band\b|[,&/+])\s*/).map((v) => v.trim())
  if (parts.length === 2 && parts.includes('property') && parts.includes('gl')) return ['Property', 'GL']
  if (norm === 'gl') return ['GL']
  if (norm === 'property') return ['Property']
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
  const controls: TextBoxes = new Map()
  let emptyPage = 0
  let allRaster = true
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
      const notes = await page.getAnnotations({ intent: 'any' })
      if (notes.length) bindFields(file, fields, controls, n, notes, box)
      const operators = await page.getOperatorList()
      const images = operators.fnArray.filter((v: number) => v === 85 || v === 86)
      if (fields.length === start) {
        if (!emptyPage) emptyPage = n
        // Accept only one raster per page without text, drawing overlays or annotations.
        // Permit an empty PDF text setup (31/32/36/37), never a text painting operator.
        // 1 dependency, 10/11 save/restore, 12 transform, 85/86 image.
        if (
          images.length !== 1 ||
          operators.fnArray.some((v: number) => ![1, 10, 11, 12, 31, 32, 36, 37, 85, 86].includes(v)) ||
          notes.length ||
          box.width > 1200 ||
          box.height > 1500 ||
          Math.min(box.width, box.height) < 200
        )
          allRaster = false
      } else {
        allRaster = false
        if (operators.fnArray.some((v: number) => [82, 83, 84, 85, 86, 87, 88, 89, 90].includes(v)))
          file.problems.push(
            'Page ' + n + ' includes image content. Obtain a text-only copy for automated review.',
          )
      }
      page.cleanup()
    }
    if (emptyPage) {
      if (allRaster && doc.numPages === 2) file.imageOnly = true
      requireThat(
        false,
        'No readable text on page ' + emptyPage + '. Ask for a text PDF or verify the scan manually.',
      )
    }
  } finally {
    await doc.cleanup().catch(() => {})
    await doc.loadingTask?.destroy().catch(() => {})
  }
  const { has, field, names } = indexForm(fields, file, controls)
  const appForm =
    has('Commercial insurance application') ||
    has('Lines requested') ||
    has('Coverage requested') ||
    has('Total insured value (USD)')
  const lossForm =
    has('Claims history') ||
    ((has('Issued') || has('Issued on')) && (has('Coverage') || has('Scope') || has('Number of claims')))
  if (appForm && lossForm) {
    file.problems.push(
      'The packet contains both a loss report and an application. Please provide the forms separately.',
    )
    return
  }
  if (appForm) {
    file.kind = 'application'
    file.insured = names('Commercial insurance application', 'Applicant', 'Named insured', 'Insured')
    const value = currency(field('value', 'Total insured value (USD)'))
    const requested = covers(field('lines', 'Coverage requested', 'Lines requested'))
    const term = isoUS(field('term', 'Proposed effective date', 'Proposed term'))
    const activity = field('industry', 'Business activity', 'Industry')
    const industry = /^(wholesale|retail) trade$/i.test(activity)
      ? activity[0].toUpperCase() + activity.slice(1).toLowerCase()
      : activity
    const broker = field('broker', 'Broker')
    const gl = currency(field('gl', 'General liability limit (USD)', 'GL per occurrence'))
    const aggregate = currency(field('aggregate', 'Aggregate GL'))
    const sales = currency(field('sales', 'Annual sales'))
    file.application = { term, industry, value, broker, lines: requested, gl, aggregate, sales }
    if (requested.length === 0) file.problems.push('Check the lines of business requested.')
    if (requested.includes('GL') && (!gl || (file.marks.aggregate && !aggregate)))
      file.problems.push('Confirm the general liability limits.')
    const dates = term
      .split(' to ')
      .map((x) => isoUS(x.replace(/^(\d\d\/\d\d\/)(\d\d)$/, (_t, md, y) => md + '20' + y)))
    if (!dateOK(term) && !(dates.length === 2 && dates.every(dateOK) && dates[0] < dates[1]))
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
  } else if (lossForm) {
    file.kind = 'history'
    file.insured = names('Claims history', 'Insured', 'Applicant', 'Named insured')
    const issued = isoUS(field('issued', 'Issued on', 'Issued'))
    const policy = fields.find((f, i) => fields[i - 1]?.text === 'Policy series')?.text ?? ''
    const lines = covers(field('lines', 'Coverage', 'Scope'))
    const spans: [string, string][] = []
    if (has('Loss history from') || has('History starts')) {
      spans.push([
        isoUS(field('start', 'Loss history from', 'History starts')),
        isoUS(field('end', 'Valued through', 'History through')),
      ])
    } else {
      for (const f of fields.filter((m) => /^Period \d+$/.test(m.text))) {
        const s = field('period' + (spans.length + 1), f.text).split(' through ')
        spans.push([isoUS(s[0]), isoUS(s[1] || '')])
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
    const date = isoUS(field('date', 'Date of loss'))
    if (date && (!dateOK(date) || !spans.some(([from, to]) => from <= date && date <= to)))
      file.problems.push('The date of loss falls outside the reported period.')
    let claims: number | null = null,
      incurred: number | null = null
    if (has('Number of claims')) {
      const n = field('claims', 'Number of claims')
      claims = /^\d{1,5}$/.test(n) ? Number(n) : null
      const paid = currency(field('paid', 'Paid claims (USD)')),
        reserve = currency(field('reserve', 'Open reserves (USD)'))
      if (paid !== null && reserve !== null && Number.isSafeInteger(paid + reserve)) incurred = paid + reserve
      if (has('Total incurred USD') && currency(field('incurred', 'Total incurred USD')) !== incurred)
        file.problems.push('The reported incurred amount differs from payments and reserves.')
    } else if (has('Total incurred USD')) {
      claims = 1
      incurred = currency(field('incurred', 'Total incurred USD'))
      const paid = currency(field('paid', 'Paid USD')),
        reserve = currency(field('reserve', 'Outstanding USD'))
      if (incurred === null || paid === null || reserve === null || paid + reserve !== incurred)
        file.problems.push('Reconcile the claim total with payments and reserves.')
      file.marks.claims = file.marks.incurred
    } else {
      const none = fields.find((f) =>
        /^(?:No claims reported for the periods and lines shown above\.|No (?:claims|losses)(?: were)? reported[.]?)$/i.test(
          f.text,
        ),
      )
      if (none) {
        claims = 0
        incurred = 0
        file.marks.claims = none
      }
    }
    if (claims && fields.some((f) => /^no (?:claims|losses)(?: were)? reported\b/i.test(f.text)))
      file.problems.push('A no-loss statement conflicts with the reported claims.')
    if (!lines.length) file.problems.push('Confirm the lines covered by this loss report.')
    if (claims === null || incurred === null || (!claims && (incurred !== 0 || !!date || !!status)))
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
  inspectRemainder(file, fields, controls)
  // Keep bounded, independent text runs with their page coordinates for
  // passage search. These are never fed back into the form interpretation.
  const used = Object.values(file.marks)
  let count = 0
  for (const m of fields) {
    if (count >= 10) break
    if (
      !m.text ||
      m.text.split(/\s+/).length < 5 ||
      m.text.length > 500 ||
      controls.has(m) ||
      used.some(
        (v) =>
          v.page === m.page &&
          Math.abs(m.y - v.y) < 0.0001 &&
          m.x >= v.x - 0.0001 &&
          m.x + m.w <= v.x + v.w + 0.0001,
      )
    )
      continue
    if (
      /^(?:page \d|synthetic\b|for demonstration|fictional\b|for training\b|sample document|tarnfield\b)/i.test(
        m.text,
      )
    )
      continue
    file.marks['passage' + ++count] = m
  }
  if (file.kind !== 'unsupported' && !file.insured) file.problems.push('The named insured is missing.')
}
