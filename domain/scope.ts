import {
  current,
  attachmentHolds,
  writerFor,
  type Submission,
  type Component,
  type Source,
  type Site,
  type Writer,
} from './model'

import { writtenPermission, type WrittenPermission } from './permission'
import { supportingLines, pauseEvidence } from './instructions'
import { lines } from './model'
import { brokerFacts } from './brokerFacts'
import { confirmsReplacement, outstandingValues, valueNotices } from './values'
export { supportingLines } from './instructions'

export function unresolved(s: Submission) {
  const readings = s.messages
    .map((m) => {
      if (m.reading.intent === 'hold') return m
      // Historical readings never override a current deterministic pause.
      const flagged = pauseEvidence(lines(m), s.messages.slice(0, m.number - 1).flatMap(lines))
      return flagged.length
        ? {
            ...m,
            reading: {
              ...m.reading,
              intent: 'hold' as const,
              lines: flagged,
              explanation: 'The broker requested a pause. A later written release is required.',
            },
          }
        : m
    })
    .filter(
      (m) =>
        m.number > (s.scopeReview?.turn ?? 0) &&
        !(m.reading.intent === 'hold' && m.number <= (s.release?.turn ?? 0)) &&
        ['manual', 'change', 'unclear', 'hold'].includes(m.reading.intent) &&
        !(m.reading.guard === 'forms' && m.reading.intent === 'unclear' && confirmsReplacement(s, m)),
    )
  for (const flag of s.readingFlags ?? []) {
    if (flag.at <= (s.scopeReview?.at ?? -1) || (flag.kind === 'hold' && flag.at <= (s.release?.at ?? -1)))
      continue
    const m = s.messages[flag.turn - 1]
    if (m)
      readings.push({
        ...m,
        reading: {
          intent: flag.kind === 'hold' ? 'hold' : 'unclear',
          edits: [],
          lines: [flag.line],
          method: 'manual',
          version: 'Reviewer flag',
          explanation: flag.reason,
          guard: flag.kind === 'hold' ? 'release' : 'clarify',
        },
      })
  }
  for (const pause of attachmentHolds(s)) {
    const m = s.messages[pause.mail - 1]
    if (m)
      readings.push({
        ...m,
        reading: {
          intent: 'hold',
          edits: [],
          lines: [],
          method: 'rules',
          version: 'PDF instruction',
          attachment: pause.source,
          explanation: pause.detail,
          guard: 'release',
        },
      })
  }
  return readings
}
export function hasOpenHold(s: Submission) {
  return unresolved(s).some((m) => m.reading.intent === 'hold')
}
export function releaseReview(s: Submission): WrittenPermission {
  const pauses = unresolved(s).filter((m) => m.reading.intent === 'hold')
  if (!pauses.length || s.messages.length <= Math.max(...pauses.map((m) => m.number)))
    return { choices: [], reason: 'This file is paused. A later, explicit written release is required.' }
  return writtenPermission(s)
}
export function releaseChoices(s: Submission) {
  return releaseReview(s).choices
}

export function inclusionChoice(s: Submission, site: Site) {
  const address = site.address
    .split(',')[0]
    .trim()
    .replace(/^\d+\s+/, '')
    .toLowerCase()
  const grid = current(s, 'schedule')
  if (
    !grid?.sheet ||
    address.length < 4 ||
    grid.sheet.sites.filter((r) => r.address.toLowerCase().includes(address)).length !== 1
  )
    return
  return supportingLines(s.messages.at(-1)!).find(
    (l) =>
      !l.id.endsWith('.S') &&
      l.text.toLowerCase().includes(address) &&
      /\b(?:includ(?:e|ed|ing)|add|keep|retain|cover)\b/i.test(l.text) &&
      !/\b(?:if|unless|except|not|don['’]t|exclude|uncertain|maybe|might|option|pending|possibly|previously)\b|\?/i.test(
        l.text,
      ),
  )
}
/** A click cannot replace a written release, corrected figures or a new scope
 * instruction. Return only the lines a reviewer may cite for this action. */
export function scopeGate(s: Submission) {
  const latest = s.messages.at(-1)!
  const open = unresolved(s)
  const pauses = open.filter((m) => m.reading.intent === 'hold')
  let choices = supportingLines(latest)
  const block = (reason: string) => ({ allowed: false, reason, choices: [] as typeof choices })
  if (pauses.length) {
    const review = releaseReview(s)
    choices = review.choices
    if (!choices.length) return block(review.reason)
  }
  if (outstandingValues(s).length)
    return block(
      'The broker’s correction is still missing from the current forms. Reconcile the application and schedule first.',
    )
  const facts = brokerFacts(s)
  const mismatch = facts.find((f) => !f.resolvedBy)
  if (mismatch) return block(mismatch.title + '. Confirm the matching evidence first.')
  const grid = current(s, 'schedule')
  if (grid?.sheet && !grid.sheet.optionalLastSite && (s.scopeReview?.turn ?? 0) < grid.mail) {
    const conditional = grid.sheet.sites.filter((t) => t.scope === 'See email')
    if (conditional.length) {
      const selected = conditional.map((site) => inclusionChoice(s, site))
      if (selected.some((x) => !x))
        return block('The schedule refers to broker instructions. Confirm each listed location in writing.')
      choices = choices.filter((l) => selected.some((x) => x?.id === l.id))
      if (!choices.length) return block('Select a written confirmation of the location marked for review.')
    }
  }
  const edits = open.filter((m) => m.reading.intent !== 'hold')
  if (!edits.length) return { allowed: true, choices, reason: '' }
  const offer = exclusionOffer(s)
  if (offer && edits.every((m) => m.number === latest.number && m.reading.version !== 'Reviewer flag'))
    return { allowed: true, choices: [offer.line], reason: '' }
  const confirmed = valueNotices(s).filter((n) => !n.needs.length)
  const app = current(s, 'application')
  const aligned =
    !!app?.application?.value &&
    app.application.value === grid?.sheet?.total &&
    !app.problems.length &&
    !grid.problems.length
  for (const edit of edits) {
    const sameTurn = latest.number === edit.number
    const supported =
      aligned &&
      (confirmed.some((c) => c.turn === edit.number) ||
        (edit.reading.version !== 'Reviewer flag' &&
          edit.reading.intent !== 'change' &&
          facts.some((f) => f.turn === edit.number && f.resolvedBy)))
    const updated = aligned && app!.mail > edit.number && grid!.mail > edit.number
    if (
      edit.reading.intent === 'manual' &&
      s.returned &&
      s.manual === undefined &&
      edit.reading.guard !== 'forms' &&
      !pauses.length
    )
      continue
    if (sameTurn && (!supported || edit.reading.version === 'Reviewer flag'))
      return block(
        'A second reading of the same email cannot resolve this instruction. Obtain written confirmation or corrected forms.',
      )
    if (!sameTurn) {
      const restored = choices.filter(
        (l) =>
          !l.id.endsWith('.S') &&
          /\b(?:as (?:originally )?(?:filed|submitted|signed)|no (?:change|changes) (?:to|in|at)|keep (?:both|all|the original)|originally signed (?:figures|schedule)|full (?:original|filed) schedule|(?:confirm|use) (?:the )?(?:original|filed) (?:values|schedule))\b/i.test(
            l.text,
          ) &&
          !/\b(?:not|don't|don’t|except|if|unless|but|pending|wait|only|might|perhaps|may|maybe|previously|conditional|once)\b|\?/i.test(
            l.text,
          ),
      )
      if (!supported && !updated) {
        if ((pauses.length || s.release?.turn === latest.number) && edit.number < latest.number)
          return block(
            'Permission to resume does not settle the earlier coverage change. Confirm that change separately or obtain revised forms.',
          )
        if (!restored.length || latest.reading.intent !== 'same')
          return block(
            'The latest reply does not resolve the earlier instruction. Ask for written confirmation of the filed scope or revised forms.',
          )
        choices = restored
      } else {
        const precise = choices.filter(
          (l) =>
            !l.id.endsWith('.S') &&
            /\b(?:replac\w*|revis\w*|schedul\w*|confirm\w*|applicatio\w*|correct\w*|attach\w*|forms?|values?|use|filed|including)\b|\$\d/i.test(
              l.text,
            ),
        )
        if (!precise.length) return block('Cite a written broker confirmation of the current documents.')
        choices = precise
      }
    }
  }
  return {
    allowed: choices.length > 0,
    choices,
    reason: choices.length ? '' : 'Verify the latest written instructions.',
  }
}
export function canClearScope(s: Submission) {
  return scopeGate(s).allowed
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
