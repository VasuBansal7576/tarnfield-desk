import type { DocumentFile, Mark, PrintedConcern } from '../domain/model'
import { pauseEvidence } from '../domain/instructions'
import { formLabel } from './pdfLabels'

type Element = {
  subtype?: string
  rect?: number[]
  fieldType?: string
  fieldValue?: unknown
  textContent?: string[]
  annotationFlags?: number
  rotation?: number
  hidden?: boolean
  hasAppearance?: boolean
  password?: boolean
  multiLine?: boolean
  actions?: unknown
  oc?: unknown
  contentsObj?: { str?: string }
}
const consent =
  /\b(?:hold (?:off|all|this|the|our|for|until|on)|on hold|do not (?:issue|bind|quote|reply|proceed|contact|underwrite|process|work)|don['’]t (?:issue|bind|quote|contact|proceed)|no authority|not authori[sz]ed|withdraw(?:n|ing)?|pause|stop (?:work|processing)|wait (?:for|until)|approval (?:required|pending))\b/i
const directive =
  /\b(?:omit|remove (?:all|the|this|our|any)|also include|exclude (?:the|all|this|any)|in lieu of|no longer|not included|new location|additional (?:property|premises|stock|building)|subject to (?:a |the )?(?:owner|approval|survey|inspection)|unreported (?:loss|damage)|pending (?:change|claim|litigation)|building (?:is )?vacant|see (?:addendum|rider)|replace (?:these|the|this) (?:limits?|figures?|totals?))\b/i
// Each annotation and unmatched figure is assessed in its original location.
// A term in a note can require a pause even in a retired file.
function note(file: DocumentFile, mark: Mark, kind: PrintedConcern['kind'], detail: string) {
  const existing = (file.concerns ??= [])
  if (
    existing.some(
      (n) =>
        n.kind === kind &&
        file.marks[n.field].page === mark.page &&
        file.marks[n.field].x === mark.x &&
        file.marks[n.field].y === mark.y,
    )
  )
    return
  if (existing.length >= 16 && kind !== 'pause') {
    if (!file.problems.includes('Too many unverified entries. Obtain a clean document.'))
      file.problems.push('Too many unverified entries. Obtain a clean document.')
    return
  }
  const field = 'check' + (existing.length + 1)
  file.marks[field] = { ...mark, text: mark.text.slice(0, 220) }
  existing.push({ field, kind, detail: 'Page ' + mark.page + ' · ' + detail })
}
function checkInstruction(file: DocumentFile, m: Mark) {
  if (
    consent.test(m.text) ||
    (/\b(?:quot\w*|contact|terms|market|activ\w*|permission|work|proceed|authority|release|declin\w*|authoriz\w*)\b/i.test(
      m.text,
    ) &&
      pauseEvidence([{ id: 'P' + m.page, text: m.text }]).length)
  ) {
    note(file, m, 'pause', 'The form may restrict work. “' + m.text.slice(0, 140) + '”')
    return true
  }
  if (directive.test(m.text)) {
    note(
      file,
      m,
      'instruction',
      'The following wording may change the requested coverage. “' + m.text.slice(0, 140) + '”',
    )
    return true
  }
  return false
}
function overlaps(a: Mark, b: Mark) {
  return (
    a.page === b.page &&
    Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.002 &&
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.002
  )
}
const normalize = (s: string) => s.trim().replace(/\s+/g, ' ')
export type TextBoxes = Map<Mark, Mark>
/** Use the printed label, never a form's internal field name. Only accept a
 * single, visible, single-line text field with matching stored and drawn
 * strings and a unique label immediately above or left. Other widgets,
 * comments and overlapping text produce evidence for a human. */
export function bindFields(
  file: DocumentFile,
  fields: Mark[],
  controls: TextBoxes,
  page: number,
  annotations: Element[],
  viewport: { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] },
) {
  const used: Mark[] = []
  const printed = fields.filter((m) => m.page === page)
  if (annotations.length > 60) file.problems.push('Too many PDF form fields. Request a printed copy.')
  for (const item of annotations.slice(0, 60)) {
    const rect = item.rect
    if (!rect || rect.length !== 4 || !rect.every(Number.isFinite)) {
      file.problems.push('A PDF annotation is not located on the page.')
      continue
    }
    const [x, y] = viewport.convertToViewportPoint(rect[0], rect[1]),
      [z, w] = viewport.convertToViewportPoint(rect[2], rect[3])
    const entry = typeof item.fieldValue === 'string' ? item.fieldValue.trim() : ''
    const comment = String(item.contentsObj?.str || '').trim()
    const box: Mark = {
      page,
      x: Math.min(x, z) / viewport.width,
      y: Math.min(y, w) / viewport.height,
      w: Math.abs(x - z) / viewport.width,
      h: Math.abs(y - w) / viewport.height,
      text: (entry || comment || 'No visible entry').slice(0, 240),
    }
    const onPage =
      box.w > 0 && box.h > 0 && box.x >= 0 && box.y >= 0 && box.x + box.w <= 1.001 && box.y + box.h <= 1.001
    if (!onPage) {
      file.problems.push('An entry lies outside the visible PDF page. Request a clean copy.')
      continue
    }
    const seen = checkInstruction(file, box)
    if (comment && entry && entry !== comment) checkInstruction(file, { ...box, text: comment })
    const issue = (problem: string) => note(file, box, 'field', problem)
    if (item.subtype !== 'Widget') {
      if (!seen)
        note(
          file,
          box,
          'instruction',
          comment
            ? 'A PDF comment needs review. “' + comment.slice(0, 120) + '”'
            : 'An annotation could change the printed terms. Request a clean copy.',
        )
      continue
    }
    const prev = used.find((m) => overlaps(m, box))
    used.push(box)
    if (prev) {
      issue('Two editable fields overlap. Check the original form.')
      continue
    }
    if (item.hidden || ((item.annotationFlags ?? 0) & (1 | 2 | 32)) !== 0 || item.oc) {
      issue('A hidden PDF field cannot be verified.')
      continue
    }
    if (
      item.fieldType !== 'Tx' ||
      item.rotation ||
      item.multiLine ||
      item.password ||
      item.actions ||
      entry.length > 180 ||
      (comment && comment !== entry)
    ) {
      issue('Unsupported PDF field. Request a printed copy showing the final entries.')
      continue
    }
    if (!entry) {
      issue('A PDF field is empty. Confirm the missing entry.')
      continue
    }
    const candidates = printed.filter(
      (m) =>
        formLabel(m.text) &&
        ((Math.abs(m.x - box.x) < 0.025 && box.y - (m.y + m.h) >= -0.001 && box.y - (m.y + m.h) < 0.026) ||
          (Math.abs(m.y + m.h / 2 - box.y - box.h / 2) < 0.009 &&
            box.x - m.x - m.w > -0.001 &&
            box.x - m.x - m.w < 0.23)),
    )
    const label = candidates[0]
    const dispute = (kind: 'overlay' | 'appearance', other?: string) => {
      if (
        candidates.length !== 1 ||
        formLabel(label.text) !== 'Total insured value (USD)' ||
        !other ||
        other === entry
      )
        return
      const money = /^(?:\$\s?|USD )(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.00)?$/
      if ([entry, other].every((v) => v.length <= 20 && money.test(v)))
        box.disagreement = { kind, first: other, second: entry }
    }
    const face = item.textContent
    if (
      !item.hasAppearance ||
      !Array.isArray(face) ||
      face.length !== 1 ||
      normalize(face[0]) !== normalize(entry)
    ) {
      if (face?.length === 1) dispute('appearance', face[0])
      if (face?.length) checkInstruction(file, { ...box, text: face.join(' ').slice(0, 200) })
      issue(
        'The form shows “' +
          (face?.join(' ').slice(0, 70) || 'no visible value') +
          '” but its saved field says “' +
          entry.slice(0, 70) +
          '”. Obtain a new copy.',
      )
      continue
    }
    const under = printed.filter((m) => overlaps(box, m))
    if (under.length) {
      if (under.length === 1) dispute('overlay', under[0].text)
      issue(
        'A typed field covers printed text. Printed “' +
          under[0].text.slice(0, 68) +
          '”. Typed “' +
          entry.slice(0, 68) +
          '”. Confirm the current version.',
      )
      continue
    }
    if (!label || candidates.length !== 1 || controls.has(label)) {
      if (!seen) issue('A filled entry has no single printed label. Verify its meaning on the original.')
      continue
    }
    controls.set(label, { ...box, typedLabel: label.text })
    file.typedFields = (file.typedFields ?? 0) + 1
  }
}
const sum =
  /(?:[$£¥€]\s*\d|\b(?:USD|EUR|CAD|GBP|AUD|JPY)\s*\d|\b\d{1,3}(?:,\d{3})+\b|\b\d{6,}\b|\b\d+(?:\.\d+)?\s*(?:million|thousand|mm|m|k)\b)/i
const reference =
  /^(?:prior (?:year |term )?|expiring )(?:property |package )?(?:value|limit|premium|tiv)$|^(?:target |estimated |annual |expiring |prior (?:term |year )?)?premium(?: \(usd\))?$/i
const onlyAmount = /^(?:USD ?|\$ ?)?\d[\d,]*(?:\.\d\d)?(?: USD)?$/i
const base = (m: Mark) => m.y + m.h
export function inspectRemainder(file: DocumentFile, fields: Mark[], controls: TextBoxes) {
  const normal = Object.entries(file.marks)
    .filter(([k]) => !k.startsWith('check'))
    .map(([, v]) => v)
  for (const [label, mark] of controls) {
    if (!normal.includes(mark))
      note(
        file,
        mark,
        'field',
        'An extra “' + label.text.slice(0, 70) + '” entry could not be used. Check the source.',
      )
  }
  for (const m of fields) {
    const found = normal.some(
      (v) =>
        v.page === m.page &&
        Math.abs(m.y - v.y) < 0.00001 &&
        m.x >= v.x - 0.00001 &&
        m.x + m.w <= v.x + v.w + 0.0001,
    )
    if (checkInstruction(file, m) || found || formLabel(m.text) || !sum.test(m.text)) continue
    const left = fields.filter(
      (a) => a !== m && a.page === m.page && Math.abs(base(a) - base(m)) < 0.0065 && a.x + a.w < m.x,
    )
    if (left.length === 1 && reference.test(left[0].text) && onlyAmount.test(m.text)) continue
    if (
      /^(?:estimated |annual |target |expiring |prior )?premium\s*:\s*(?:USD\s*|\$)\d[\d,]*(?:\.\d\d)?$/i.test(
        m.text,
      )
    )
      continue
    if (file.concerns?.some((c) => overlaps(file.marks[c.field], m) && c.kind === 'field')) continue
    note(file, m, 'amount', 'This figure is outside the verified fields. “' + m.text.slice(0, 120) + '”')
  }
}
