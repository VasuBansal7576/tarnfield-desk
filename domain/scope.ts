import {
  current,
  lines,
  writerFor,
  type Message,
  type Submission,
  type Component,
  type Source,
  type Writer,
} from './model'

export function unresolved(s: Submission) {
  return s.messages.filter(
    (m) =>
      m.number > (s.scopeReview?.turn ?? 0) &&
      ['manual', 'change', 'unclear', 'hold'].includes(m.reading.intent),
  )
}
export function releaseLine(text: string) {
  const no =
    /\b(no|never|not|don't|don’t|cannot|can't|can't|would|if|once|until|before|unless|may|might|when|could|only|previously|last year)\b|[?]/i
  return (
    !no.test(text) &&
    /^(?:(?:yes|hi|okay|ok|confirmed|thanks)[,!.\s]+)?(?:please (?:resume|proceed)|go ahead and (?:quote|resume)|you can proceed|(?:please )?(?:release|lift) the hold|the hold is lifted)\b/i.test(
      text.trim(),
    )
  )
}
export function hasOpenHold(s: Submission) {
  return unresolved(s).some((m) => m.reading.intent === 'hold')
}
export function canClearScope(s: Submission) {
  const pauses = unresolved(s).filter((m) => m.reading.intent === 'hold')
  if (!pauses.length) return true
  const latest = s.messages.at(-1)!
  return (
    latest.number > pauses.at(-1)!.number &&
    supportingLines(latest).some((l) => !l.id.endsWith('.S') && releaseLine(l.text))
  )
}
export function supportingLines(m: Message) {
  const usable = []
  for (const line of lines(m)) {
    const text = line.text.trim()
    if (/^(?:-{2,}\s*(original|forwarded)|on .+ wrote:|from:\s|sent from my|best regards[,! ]*$)/i.test(text))
      break
    if (text.startsWith('>') || text.length < 5 || text === m.from || text === m.sender) continue
    if (/^(hi|hello|dear|hey|thank you|thanks|regards|best|sincerely)(?:\s+[\w.]+){0,2}[,.! ]*$/i.test(text))
      continue
    usable.push(line)
  }
  return usable
}
/** An optional site can be excluded only when the original subtotal, formula,
 * application and unquoted broker line all independently support it. */
export function exclusionOffer(s: Submission) {
  const grid = current(s, 'schedule'),
    app = current(s, 'application'),
    sheet = grid?.sheet
  const opt = sheet?.optionalLastSite,
    last = sheet?.sites.at(-1),
    msg = s.messages.at(-1)!
  if (
    !grid ||
    !opt ||
    !last ||
    last.id !== opt.id ||
    !last.amount ||
    grid.problems.length ||
    app?.problems.length ||
    opt.sum !== app?.application?.value ||
    hasOpenHold(s) ||
    s.scopeReview?.excluded
  )
    return null
  const name = last.address
    .split(',')[0]
    .toLowerCase()
    .replace(/^\d+\s+/, '')
  if (name.length < 4) return null
  const candidates = supportingLines(msg).filter((l) => {
    const v = l.text.toLowerCase()
    if (/\b(not|never|may|maybe|unsure|unknown|if|don't|until confirmed)\b/.test(v)) return false
    return v.includes('leave ' + name + ' out') || v.includes('exclude ' + name) || v.includes('omit ' + name)
  })
  if (candidates.length !== 1) return null
  return { site: last, sheetId: grid.id, sum: opt.sum, line: candidates[0] }
}
export function reviewedSheet(s: Submission) {
  const grid = current(s, 'schedule'),
    sheet = grid?.sheet
  const removed = s.scopeReview?.excluded
  if (
    !removed ||
    !grid ||
    !sheet ||
    removed.sheetId !== grid.id ||
    sheet.optionalLastSite?.id !== removed.site
  )
    return sheet
  return {
    ...sheet,
    sites: sheet.sites.filter((t) => t.id !== removed.site),
    total: sheet.optionalLastSite.sum,
  }
}
export const interests: Record<Component, string> = {
  whole: 'whole location',
  building: 'building',
  contents: 'contents',
  income: 'business income',
}
export type ScopeImpact = {
  current: number
  delta: number
  proposed: number
  authority: Writer
  field: Source
  total: Source
  message: Source
  site: string
  component: Component
  sentence: string
}
/**
 * A counterfactual for one grounded removal on a clean, matching schedule.
 * No model-supplied number is accepted. This never feeds the confirmed amount.
 */
export function scopeImpact(s: Submission): ScopeImpact | null {
  const m = s.messages.at(-1)!,
    grid = current(s, 'schedule'),
    app = current(s, 'application')
  const sheet = grid?.sheet,
    amount = sheet?.total
  if (
    !grid ||
    !sheet ||
    !amount ||
    grid.problems.length ||
    app?.problems.length ||
    app?.application?.value !== amount ||
    m.reading.intent !== 'change' ||
    m.reading.edits.length !== 1 ||
    !unresolved(s).includes(m)
  )
    return null
  const edit = m.reading.edits[0],
    site = sheet.sites[Number(edit.site.slice(1)) - 1]
  const line = supportingLines(m).find((x) => m.reading.lines.includes(x.id))
  if (!site || !line || edit.action !== 'remove' || !['Current', undefined].includes(site.scope)) return null
  const part = edit.component === 'whole' ? site : site.fields?.[edit.component]
  if (!part?.amount || part.amount >= amount) return null
  const proposed = amount - part.amount
  return {
    current: amount,
    delta: part.amount,
    proposed,
    authority: writerFor(proposed),
    field: { file: grid.id, field: part.cell },
    total: { file: grid.id, field: sheet.totalRef },
    message: { file: 'mail-' + m.number, field: line.id },
    site: site.address,
    component: edit.component,
    sentence: line.text,
  }
}
