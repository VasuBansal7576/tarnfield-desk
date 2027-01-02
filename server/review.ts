import { remainingLines } from '../domain/secondLook'
import { z } from 'zod'
import {
  activeFiles,
  current,
  requireThat,
  DeskError,
  type Role,
  type Snapshot,
  DOC_TYPES,
} from '../domain/model'
import { supportingLines, scopeGate, hasOpenHold, reviewedSheet } from '../domain/scope'
import { handoffNote, compareFiles } from '../domain/brief'
import type { ReviewPlan } from '../domain/review'
import { act } from './workflow'

/** A shortcut only for one unambiguous newer copy per document kind.
 * The preview runs the real guards in memory. Each part is confirmed by
 * the reviewer, checked again at commit and retained as a separate revision. */
export const reviewSchema = z
  .object({
    basis: z.string().regex(/^[a-f0-9]{64}$/),
    pairs: z
      .array(z.object({ old: z.string(), current: z.string() }).strict())
      .min(1)
      .max(3),
    line: z.string().min(1),
    reason: z.string().trim().min(12).max(1500),
    note: z.string().trim().max(1500),
    value: z.number().int().positive().safe(),
    scope: z.boolean(),
    approve: z.literal(true),
  })
  .strict()
type Confirmation = z.infer<typeof reviewSchema>
export async function reviewPlan(last: Snapshot): Promise<ReviewPlan | null> {
  const s = last.state,
    latest = s.messages.at(-1)!
  if (
    s.stage !== 'review' ||
    s.owner !== 'assistant' ||
    !s.analysis.problems.some((p) => p.code === 'versions') ||
    hasOpenHold(s)
  )
    return null
  const files = activeFiles(s)
  if (files.some((f) => f.kind === 'unsupported' || !f.insured || f.insured !== s.analysis.insured))
    return null
  const pairs = [],
    changes = [],
    names = []
  for (const kind of ['application', 'schedule', 'history'] as const) {
    const family = files.filter((f) => f.kind === kind).sort((a, b) => a.mail - b.mail)
    if (family.length <= 1) continue
    const [older, next] = family
    if (
      family.length > 2 ||
      next.mail !== latest.number ||
      older.mail === next.mail ||
      next.problems.length ||
      older.sheet?.optionalLastSite ||
      next.sheet?.optionalLastSite
    )
      return null
    pairs.push({ old: older.id, current: next.id })
    names.push(DOC_TYPES[kind].toLowerCase())
    changes.push(...compareFiles(older, next))
  }
  if (!pairs.length || !changes.length || changes.length > 10) return null
  const reason =
    'Message ' +
    latest.number +
    ' supplies the updated ' +
    names.join(' and ') +
    '. ' +
    changes.map((c) => c.label + ' · ' + c.values.map((v) => v.text).join(' → ')).join('. ') +
    '.'
  if (reason.length > 1400) return null
  try {
    let test = await act(last, { type: 'select', pairs, reason }, 'assistant', s.updated + 1)
    const scope = test.state.analysis.problems.some((p) => p.group === 'scope')
    const evidence = scope ? scopeGate(test.state).choices : supportingLines(latest)
    const choices = evidence.filter(
      (l) =>
        !l.id.endsWith('.S') &&
        /\b(?:attach\w*|replac\w*|revis\w*|confirm\w*|correct\w*|as filed|current|updated)\b/i.test(l.text) &&
        !/\b(?:unless|but|ignore|disregard|pending|except|until|subject to|not yet|do not|don['’]t)\b|[?]/i.test(
          l.text,
        ),
    )
    if (choices.length !== 1) return null
    const line = choices[0]
    if (scope)
      test = await act(
        test,
        { type: 'scope', approve: true, line: line.id, reason },
        'assistant',
        s.updated + 2,
      )
    const preview = test.state,
      a = preview.analysis,
      sheet = reviewedSheet(preview)
    if (
      a.problems.length ||
      !a.amount ||
      !a.minimum ||
      !sheet ||
      sheet.renewal ||
      remainingLines(preview).length
    )
      return null
    return {
      revision: s.rev,
      basis: last.event.digest,
      pairs,
      scope,
      line,
      reason,
      changes,
      amount: a.amount,
      locations: sheet.sites.length,
      gl: current(preview, 'application')?.application?.gl ?? null,
      minimum: a.minimum,
      recommendation: a.recommendation,
      exceptions: a.exceptions.map((t) => t.detail),
      note: handoffNote(preview),
    }
  } catch (e) {
    if (e instanceof DeskError) return null
    throw e
  }
}
export async function confirmReview(
  last: Snapshot,
  raw: unknown,
  role: Role,
  at: number,
): Promise<Snapshot[]> {
  requireThat(role === 'assistant', 'Only the assigned assistant can verify forms.', 403)
  const parsed = reviewSchema.safeParse(raw)
  requireThat(parsed.success, 'Confirm each replacement and re-enter the total before handoff.')
  const input: Confirmation = parsed.data
  requireThat(input.basis === last.event.digest, 'This review has changed. Check the latest documents.', 409)
  const plan = await reviewPlan(last)
  requireThat(
    plan &&
      plan.scope === input.scope &&
      plan.line.id === input.line &&
      input.pairs.length === plan.pairs.length &&
      plan.pairs.every((p) => input.pairs.some((q) => p.old === q.old && p.current === q.current)),
    'The evidence or version selection changed. Review the replacements again.',
    409,
  )
  const steps = [await act(last, { type: 'select', pairs: input.pairs, reason: input.reason }, role, at)]
  if (plan.scope)
    steps.push(
      await act(
        steps.at(-1)!,
        { type: 'scope', line: input.line, reason: input.reason, approve: true },
        role,
        at + 1,
      ),
    )
  steps.push(
    await act(
      steps.at(-1)!,
      {
        type: 'handoff',
        reading: 'same',
        line: input.line,
        value: input.value,
        approve: true,
        note: input.note,
      },
      role,
      at + steps.length,
    ),
  )
  return steps
}
