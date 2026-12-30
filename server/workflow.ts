import { z } from 'zod'
import {
  activeFiles,
  current,
  PEOPLE,
  GUIDE,
  sha,
  requireThat,
  DeskError,
  usd,
  availableTarget,
  TERMINAL,
  type Submission,
  type Role,
  type Message,
  type EventRecord,
  type DocumentFile,
  type Analysis,
  type Snapshot,
  type Writer,
} from '../domain/model'
import { analyze, canClearScope, unresolved } from './analysis'
import {
  hasOpenHold,
  releaseLine,
  scopeImpact,
  supportingLines,
  exclusionOffer,
  reviewedSheet,
} from '../domain/scope'
import { readMail } from './mail'
import type { ModelPort } from './language'

const reason = z.string().trim().min(12, 'Give a specific reason of at least 12 characters.').max(1500)
const draft = z.string().trim().min(20).max(4000)
const writer = z.enum(['underwriter', 'senior', 'chief'])
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('draft'), body: draft }).strict(),
  z.object({ type: z.literal('send'), body: draft, approve: z.literal(true) }).strict(),
  z
    .object({
      type: z.literal('select'),
      pairs: z
        .array(z.object({ old: z.string(), current: z.string() }).strict())
        .min(1)
        .max(10),
      reason,
    })
    .strict(),
  z
    .object({
      type: z.literal('scope'),
      line: z.string().min(1),
      reason,
      approve: z.literal(true),
      exclude: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('handoff'),
      value: z.number().int().positive().safe(),
      line: z.string().min(1),
      approve: z.literal(true),
      note: z.string().trim().max(1500),
      reading: z.enum(['other', 'same']),
    })
    .strict(),
  z.object({ type: z.literal('return'), reason }).strict(),
  z.object({ type: z.literal('manual'), reason, approve: z.literal(true) }).strict(),
  z
    .object({
      type: z.literal('decision'),
      action: z.enum(['quote', 'decline', 'refer']),
      reason,
      approve: z.literal(true),
      to: writer.optional(),
      exceptionApproval: reason.optional(),
    })
    .strict(),
])
export type CaseAction = z.infer<typeof actionSchema>
export type Actor = Role | 'intake'
export const person = (role: Actor) => (role === 'intake' ? 'Intake agent' : PEOPLE[role].name)
export function entries(s: Submission) {
  return s.messages.map((m) => m.hash).concat(activeFiles(s).map((f) => f.id))
}
export function evidenceDigest(s: Submission) {
  return sha(
    JSON.stringify({
      sources: entries(s),
      retired: s.retired,
      guide: GUIDE,
      analysis: s.analysis,
      scope: s.scopeReview,
    }),
  )
}
export async function record(
  previous: Snapshot | undefined,
  state: Submission,
  by: Actor,
  time: number,
  title: string,
  memo: string,
  changes: string[] = [],
  staged = false,
): Promise<Snapshot> {
  state.updated = time
  state.rev = (previous?.state.rev || 0) + 1
  const details: Omit<EventRecord, 'digest'> = {
    caseId: state.id,
    revision: state.rev,
    time,
    title,
    memo,
    by,
    stage: state.stage,
    actor: person(by),
    sources: entries(state),
    recommendation: state.analysis.recommendation,
    guide: state.analysis.guide,
    previous: previous?.event.digest || 'origin',
    changes,
    ...(staged ? { staged: true } : {}),
  }
  const encoded = JSON.stringify({ state, event: details })
  requireThat(
    new TextEncoder().encode(encoded).byteLength < 700_000,
    'This case exceeds the demo snapshot limit. No changes were made.',
  )
  const digest = await sha(encoded)
  return { state, event: { ...details, digest } }
}
export async function validateTrail(history: Snapshot[]) {
  let last = 'origin'
  for (const [i, snap] of history.entries()) {
    const { digest, ...info } = snap.event
    if (
      info.previous !== last ||
      snap.state.id !== history[0].state.id ||
      info.caseId !== snap.state.id ||
      snap.state.rev !== i + 1 ||
      info.revision !== i + 1 ||
      (await sha(JSON.stringify({ state: snap.state, event: info }))) !== digest
    )
      return false
    last = digest
  }
  return history.length > 0
}
function diff(newFiles: DocumentFile[], previous: DocumentFile[]) {
  return newFiles.map((f) => {
    const old = previous.filter((d) => d.kind === f.kind).at(-1)
    const detail = (doc: DocumentFile) =>
      doc.application
        ? usd(doc.application.value)
        : doc.sheet
          ? usd(doc.sheet.total)
          : doc.history
            ? 'Issued ' + doc.history.issued
            : 'Manual check'
    return f.name + ' · ' + (old ? detail(old) + ' → ' : '') + detail(f)
  })
}
export async function openSubmission(
  raw: Uint8Array,
  id: string,
  time: number,
  sample?: string,
  seed = false,
  port?: ModelPort,
) {
  const { message, documents } = await readMail(raw, undefined, sample, port)
  const s: Submission = {
    id,
    rev: 0,
    received: time,
    updated: time,
    stage: 'review',
    owner: 'assistant',
    messages: [message],
    files: documents,
    retired: [],
    sent: [],
    draft: null,
    decisions: [],
    analysis: {} as Analysis,
    example: sample,
    sandboxSeed: seed,
  }
  s.analysis = analyze(s)
  return record(
    undefined,
    s,
    'intake',
    time,
    'Submission received',
    message.subject + ' · ' + documents.length + ' attachments from ' + message.from + '.',
    diff(documents, []),
    seed,
  )
}
export async function receive(
  previous: Snapshot,
  raw: Uint8Array,
  role: Role,
  time: number,
  sample?: string,
  port?: ModelPort,
) {
  const s = structuredClone(previous.state)
  requireThat(role === 'assistant', 'Only the assistant can attach a broker reply.', 403)
  requireThat(!TERMINAL.includes(s.stage), 'This file is closed. Create a new submission.')
  const { message, documents } = await readMail(raw, s, sample, port)
  const changes = diff(documents, activeFiles(s))
  if (s.verification) changes.push('The earlier handoff is no longer current. A new review is required.')
  s.messages.push(message)
  s.files.push(...documents)
  s.owner = 'assistant'
  s.stage = 'review'
  s.draft = null
  delete s.verification
  delete s.manual
  if (s.scopeReview?.excluded) delete s.scopeReview
  s.analysis = analyze(s)
  return record(
    previous,
    s,
    role,
    time,
    'Broker reply received',
    message.from + ' · ' + documents.length + ' new files. Checks rerun on the updated evidence.',
    changes,
  )
}
export function validLine(m: Message, id: string) {
  return supportingLines(m).some((line) => line.id === id)
}
function subjectFor(s: Submission) {
  return 'Re: ' + s.messages[0].subject.replace(/^(re:\s*)+/i, '')
}
export function hasNewReferral(s: Submission) {
  return (
    s.stage === 'referred' &&
    s.decisions.at(-1)?.action === 'refer' &&
    s.decisions.at(-1)?.to === s.owner &&
    s.decisions.at(-1)?.basis === s.verification?.basis
  )
}
export async function act(previous: Snapshot, raw: unknown, role: Role, time: number, staged = false) {
  const a = actionSchema.safeParse(raw)
  if (!a.success)
    throw new DeskError('Check the fields, include a specific reason when required, and confirm this action.')
  const action = a.data,
    s = structuredClone(previous.state)
  requireThat(!TERMINAL.includes(s.stage), 'A decision has already been recorded.', 409)
  requireThat(
    role === s.owner && role !== 'auditor',
    'Switch to the assigned reviewer to take this action.',
    403,
  )
  const latest = s.messages.at(-1)!
  const write = (title: string, memo: string, changes: string[] = []) =>
    record(previous, s, role, time, title, memo, changes, staged)
  if (action.type === 'manual') {
    requireThat(
      role === 'assistant' && s.stage === 'review' && s.analysis.problems.length && !hasOpenHold(s),
      'Only the assistant can request a manual check on an unresolved file.',
      403,
    )
    s.owner = 'underwriter'
    s.stage = 'manual'
    delete s.verification
    delete s.returned
    s.draft = null
    s.manual = { by: role, time, reason: action.reason }
    return write('Manual check requested', action.reason, [
      'Assigned to ' + PEOPLE.underwriter.name + ' with unresolved evidence. No quote authority.',
    ])
  }
  if (s.stage === 'manual') {
    requireThat(
      action.type === 'return' && role === 'underwriter',
      'Unverified evidence cannot support an underwriting decision. Return this file for corrections.',
      403,
    )
    s.stage = 'review'
    s.owner = 'assistant'
    s.returned = action.reason
    delete s.manual
    return write('Manual review returned', action.reason)
  }
  if (action.type === 'draft' || action.type === 'send') {
    requireThat(
      role === 'assistant' && s.stage === 'review',
      'Only an assistant reviewing an open case can write a broker request.',
      403,
    )
    requireThat(
      !unresolved(s).some((m) => m.reading.intent === 'hold'),
      'The broker asked to pause. Check for a release before further contact.',
    )
    if (action.type === 'draft') {
      s.draft = action.body
      return write('Broker draft saved', action.body)
    }
    s.sent.push({
      to: latest.sender,
      subject: subjectFor(s),
      body: action.body,
      time,
      by: role,
      turn: latest.number,
    })
    s.stage = 'waiting'
    s.draft = null
    return write('Request sent to simulated broker', action.body, ['No external email was sent.'])
  }
  if (action.type === 'select') {
    requireThat(
      role === 'assistant' && s.stage === 'review',
      'Only an assistant can select the current files.',
      403,
    )
    const existing = activeFiles(s)
    const changes: string[] = []
    const retiring = new Set(action.pairs.map((p) => p.old))
    requireThat(retiring.size === action.pairs.length, 'Select a version once.')
    for (const pair of action.pairs) {
      const old = existing.find((f) => f.id === pair.old),
        next = existing.find((f) => f.id === pair.current)
      requireThat(
        old &&
          next &&
          old.mail < next.mail &&
          !retiring.has(next.id) &&
          next.kind !== 'unsupported' &&
          (old.kind === next.kind || old.kind === 'unsupported'),
        'A replacement must be a newer document of the same kind.',
      )
      if (old.history && next.history) {
        requireThat(
          old.history.lines.every((l) => next.history!.lines.includes(l)),
          'The new report must cover every line being replaced.',
        )
        requireThat(
          old.history.spans.some(([start, end]) =>
            next.history!.spans.some(([a, b]) => start < b && a < end),
          ),
          'These periods supplement each other. Keep both histories on file.',
        )
      }
      changes.push(
        old.name + ' (mail ' + old.mail + ') replaced by ' + next.name + ' (mail ' + next.mail + ').',
      )
      s.retired.push(old.id)
    }
    s.draft = null
    s.analysis = analyze(s)
    return write('Current versions confirmed', action.reason, changes)
  }
  if (action.type === 'scope') {
    requireThat(
      role === 'assistant' && s.stage === 'review' && s.analysis.problems.some((p) => p.group === 'scope'),
      'There are no open message flags to resolve.',
    )
    requireThat(canClearScope(s), 'This file is paused. A subsequent written release is required.')
    requireThat(validLine(latest, action.line), 'Choose a current, unquoted line from the broker.')
    if (hasOpenHold(s))
      requireThat(
        supportingLines(latest).some(
          (t) => t.id === action.line && !t.id.endsWith('.S') && releaseLine(t.text),
        ),
        'Select the line that explicitly lifts the broker’s hold.',
      )
    requireThat(
      !scopeImpact(s),
      'The current forms still include the property being removed. Obtain corrected forms or a written clarification.',
    )
    const offer = exclusionOffer(s)
    if (action.exclude || current(s, 'schedule')?.sheet?.optionalLastSite) {
      requireThat(
        offer && action.exclude === offer.site.id && action.line === offer.line.id,
        'The conditional site needs explicit written exclusion and a matching subtotal. Ask for corrected documents.',
      )
    }
    const excluded = offer && action.exclude ? { site: offer.site.id, sheetId: offer.sheetId } : undefined
    s.scopeReview = {
      turn: latest.number,
      reason: action.reason,
      at: time,
      line: action.line,
      by: role,
      excluded,
    }
    s.draft = null
    s.analysis = analyze(s)
    return write('Broker instruction reviewed', action.reason, [
      'Confirmed the filed scope against ' + action.line + '. No figures were edited.',
      ...(excluded
        ? [
            'Excluded ' +
              offer!.site.address +
              ' under the written instruction. Included rows total ' +
              usd(offer!.sum) +
              '.',
          ]
        : []),
    ])
  }
  if (action.type === 'handoff') {
    requireThat(role === 'assistant' && s.stage === 'review', 'Only an assistant can prepare a handoff.', 403)
    s.analysis = analyze(s)
    requireThat(
      !s.analysis.problems.length && s.analysis.amount && s.analysis.minimum,
      'Resolve the open checks before handing this case over.',
    )
    requireThat(validLine(latest, action.line), 'Select the supporting line of the latest broker message.')
    const app = current(s, 'application')?.application
    const sheet = reviewedSheet(s)
    requireThat(
      app &&
        sheet &&
        action.value === app.value &&
        action.value === sheet.total &&
        action.value === sheet.sites.reduce((total, r) => total + (r.amount || 0), 0),
      'The amount does not match the application and location rows. Recheck the sources.',
    )
    const basis = await evidenceDigest(s)
    s.verification = {
      by: role,
      time,
      value: action.value,
      note: action.note,
      instruction: action.reading,
      evidence: action.line,
      basis,
      confirmed: activeFiles(s).map((f) => f.id),
      resolved: s.messages.map((m) => m.number),
    }
    s.owner = 'underwriter'
    s.stage = 'underwriting'
    s.draft = null
    delete s.returned
    return write(
      'Verified and handed to underwriting',
      action.note || 'Confirmed the current forms and broker instruction.',
      [
        usd(action.value) + ' verified against both sources.',
        'Email evidence · ' + action.line,
        'Assigned to ' + PEOPLE.underwriter.name + '.',
      ],
    )
  }
  requireThat(
    (s.stage === 'underwriting' || s.stage === 'referred') && s.verification && role !== 'assistant',
    'Only the assigned human underwriter can act.',
    403,
  )
  requireThat(
    s.verification.basis === (await evidenceDigest(s)) &&
      JSON.stringify(analyze(s)) === JSON.stringify(s.analysis),
    'The evidence has changed since handoff. Review the file again.',
    409,
  )
  if (action.type === 'return') {
    s.stage = 'review'
    s.owner = 'assistant'
    delete s.verification
    s.returned = action.reason
    return write('Returned for another check', action.reason)
  }
  const amount = s.analysis.amount
  requireThat(
    amount && s.analysis.minimum && !s.analysis.problems.length && s.verification.value === amount,
    'Recheck the handoff.',
  )
  requireThat(!action.to || action.action === 'refer', 'Only a referral can change the reviewer.')
  const special = s.analysis.exceptions.length > 0
  const referred = hasNewReferral(s)
  const target = availableTarget(s)
  if (action.action === 'refer') {
    requireThat(
      target && action.to === target && !action.exceptionApproval,
      'Choose the eligible reviewer for this referral.',
    )
    s.stage = 'referred'
    s.owner = target
  } else {
    requireThat(!special || referred, 'A human must refer a guide exception before it can be resolved.')
    if (action.action === 'quote') {
      const limit = role === 'underwriter' ? GUIDE.underwriter : role === 'senior' ? GUIDE.senior : Infinity
      requireThat(amount <= limit, 'This amount is above your quote authority. Refer the file.', 403)
      if (special)
        requireThat(
          action.exceptionApproval && role !== 'underwriter',
          'Explain and approve the guide exception first.',
        )
    }
    requireThat(
      !action.exceptionApproval || (special && action.action === 'quote' && referred),
      'Unexpected exception approval.',
    )
    s.stage = action.action === 'quote' ? 'quoted' : 'declined'
  }
  const receipt =
    action.action === 'refer'
      ? undefined
      : 'PAS-' + s.id.replace('TF-', '') + '-' + String(s.rev + 1).padStart(2, '0')
  s.decisions.push({
    action: action.action,
    by: role as Writer,
    to: action.to,
    time,
    reason: action.reason,
    exceptionApproval: action.exceptionApproval,
    amount,
    guidance: s.analysis.recommendation,
    basis: s.verification.basis,
    receipt,
  })
  return write(
    action.action === 'refer'
      ? 'Referred to ' + PEOPLE[s.owner].short
      : action.action === 'quote'
        ? 'Quote approved'
        : 'Decline recorded',
    action.reason,
    [
      ...(action.exceptionApproval ? ['Exception approval · ' + action.exceptionApproval] : []),
      ...(receipt
        ? ['Simulated policy record ' + receipt + ' created.']
        : ['Assigned to ' + PEOPLE[s.owner].name + '.']),
    ],
  )
}
