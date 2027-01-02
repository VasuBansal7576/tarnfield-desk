import { assignment, capturePacket } from '../domain/service'
import { factsForDecision } from '../domain/cited'
import { renewalMatches, comparePeriods } from '../domain/renewal'
import { remainingLines, reviewSources, specialistTargets } from '../domain/secondLook'
import { SCAN_ENGINE, hasScans, readScans } from '../domain/scan'
import { transferFor } from '../domain/transfers'
import { z } from 'zod'
import {
  activeFiles,
  AMOUNT_MISMATCH,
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
import { settled, pendingNotice, notificationText } from '../domain/delivery'
import { analyze, unresolved } from './analysis'
import {
  hasOpenHold,
  scopeGate,
  releaseChoices,
  scopeImpact,
  supportingLines,
  exclusionOffer,
  reviewedSheet,
} from '../domain/scope'
import { agentVersion, weights } from '../agent/version'
import { createNote, unchanged } from '../agent/note'
import { readMail } from './mail'
import { brokerPlan } from '../domain/requests'
import { briefFor, compareFiles, missingCitations } from '../domain/brief'
import type { ModelPort } from './language'

const reason = z.string().trim().min(12, 'Give a specific reason of at least 12 characters.').max(1500)
const questionIds = z.array(z.string().min(1).max(350)).max(40).optional()
const draft = z.string().trim().min(20).max(4000)
const writer = z.enum(['underwriter', 'senior', 'chief'])
const coordinate = z.number().finite().min(0).max(1)
const scanFile = z
  .object({
    id: z.string().regex(/^[a-f0-9]{64}$/),
    keyedCurrency: z.string().length(3).optional(),
    rows: z
      .array(
        z
          .object({
            page: z.number().int().min(1).max(2),
            text: z.string().trim().min(1).max(256),
            x: coordinate,
            y: coordinate,
            w: coordinate,
            h: coordinate,
            confidence: z.number().int().min(0).max(100),
            closer: z
              .object({
                text: z.string().trim().min(1).max(100),
                confidence: z.number().int().min(0).max(100),
              })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .min(8)
      .max(68),
  })
  .strict()
const journalSchema = z
  .object({
    version: z.literal(agentVersion),
    weights: z.literal(weights),
    id: z.string().max(96),
    revision: z.number().int().positive(),
    basis: z.string().regex(/^[0-9a-f]{64}$/),
    question: z.string().trim().max(220),
    elapsed: z.number().int().min(0).max(180000),
    scores: z
      .array(z.array(z.number().finite().gt(-100).lt(100)).min(1).max(104))
      .min(1)
      .max(8),
  })
  .strict()
export const actionSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('keepEvidence'),
      journal: journalSchema,
      chosen: z.array(z.string().max(125)).min(1).max(8),
      approve: z.literal(true),
    })
    .strict(),
  z
    .object({ type: z.literal('scan'), files: z.array(scanFile).length(2), approve: z.literal(true) })
    .strict(),
  z
    .object({
      type: z.literal('notify'),
      receipt: z.string().min(1).max(90),
      note: z.string().trim().max(950),
      approve: z.literal(true),
    })
    .strict(),
  z.object({ type: z.literal('draft'), body: draft, questionIds }).strict(),
  z.object({ type: z.literal('send'), body: draft, questionIds, approve: z.literal(true) }).strict(),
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
      evidence: z
        .object({ journal: journalSchema, chosen: z.array(z.string().max(125)).min(1).max(8) })
        .strict()
        .optional(),
      mailReview: z
        .object({ lines: z.array(z.string().min(3).max(16)).min(1).max(512), reason })
        .strict()
        .optional(),
      renewalCheck: z
        .object({
          header: z.string().regex(/^[A-Z]\d{1,3}$/),
          cell: z.string().regex(/^[A-Z]\d{1,3}$/),
          amount: z.number().int().positive().safe(),
        })
        .strict()
        .optional(),
      value: z.number().int().positive().safe(),
      line: z.string().min(1),
      approve: z.literal(true),
      note: z.string().trim().max(1500),
      reading: z.enum(['other', 'same']),
    })
    .strict(),
  z
    .object({
      type: z.literal('interpret'),
      kind: z.enum(['reading', 'operations']),
      line: z.string().min(1),
      reason,
      approve: z.literal(true),
    })
    .strict(),
  z.object({ type: z.literal('return'), reason }).strict(),
  z
    .object({
      type: z.literal('flag'),
      line: z.string().min(1),
      kind: z.enum(['hold', 'clarify']),
      reason,
      approve: z.literal(true),
    })
    .strict(),
  z
    .object({ type: z.literal('release'), line: z.string().min(1), reason, approve: z.literal(true) })
    .strict(),
  z.object({ type: z.literal('manual'), reason, approve: z.literal(true) }).strict(),
  z
    .object({
      type: z.literal('decision'),
      action: z.enum(['quote', 'decline', 'refer']),
      reason,
      approve: z.literal(true),
      to: writer.optional(),
      scanCheck: z.number().int().positive().safe().optional(),
      exceptionApproval: reason.optional(),
      cite: z
        .object({ basis: z.string().length(64), ids: z.array(z.string().min(1).max(40)).min(1).max(30) })
        .strict()
        .optional(),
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
      release: s.release,
      readingFlags: s.readingFlags,
      specialist: s.specialist,
      ...(hasScans(s) ? { transcription: activeFiles(s).filter((f) => f.scan) } : {}),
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
  if (state.research && !(await unchanged(state, state.research))) {
    delete state.research
    changes = [
      ...changes,
      'The supporting evidence changed. The previous AI excerpts remain in the earlier revision.',
    ]
  }
  const firstComplete = capturePacket(state, previous?.state)
  if (firstComplete !== undefined) state.firstComplete = firstComplete
  const work = assignment(state)
  const transfer = await transferFor(previous, state)
  const details: Omit<EventRecord, 'digest'> = {
    ...(transfer ? { transfer } : {}),
    ...(work ? { work } : {}),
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
    // Older packs did not record the service clock. When present it must
    // reproduce from each revision, independently of the hash chain.
    if (
      history[0].state.firstComplete !== undefined &&
      (JSON.stringify(snap.state.firstComplete) !==
        JSON.stringify(capturePacket(snap.state, history[i - 1]?.state)) ||
        JSON.stringify(info.work) !== JSON.stringify(assignment(snap.state)))
    )
      return false
    if (
      info.previous !== last ||
      snap.state.id !== history[0].state.id ||
      info.caseId !== snap.state.id ||
      snap.state.rev !== i + 1 ||
      info.revision !== i + 1 ||
      (await sha(JSON.stringify({ state: snap.state, event: info }))) !== digest
    )
      return false
    const note = snap.state.research
    const prior = history[i - 1]?.state
    if (note) {
      try {
        if (!prior || !(await unchanged(snap.state, note))) return false
        if (JSON.stringify(prior.research) !== JSON.stringify(note)) {
          if (
            info.by === 'intake' ||
            !['AI evidence linked', 'Verified and handed to underwriting'].includes(info.title) ||
            !journalSchema.safeParse(note.journal).success
          )
            return false
          const checked = await createNote(prior, info.by, info.time, note.journal, note.chosen)
          if (JSON.stringify(checked) !== JSON.stringify(note)) return false
        }
      } catch {
        return false
      }
    } else if (prior?.research && (await unchanged(snap.state, prior.research))) return false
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
  message.receivedAt = time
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
  staged = false,
) {
  const s = structuredClone(previous.state)
  requireThat(role === 'assistant', 'Only the assistant can attach a broker reply.', 403)
  requireThat(!settled(s), 'A response is already on file. Link this change for manual review.')
  const { message, documents } = await readMail(raw, s, sample, port)
  message.receivedAt = time
  if (s.verification) message.withdrewHandoff = true
  const changes = diff(documents, activeFiles(s))
  if (pendingNotice(s))
    changes.push(
      'Withdrawn before broker contact · ' +
        s.decisions.at(-1)!.receipt +
        '. A fresh human decision is required.',
    )
  if (s.verification) changes.push('The earlier handoff is no longer current. A new review is required.')
  s.messages.push(message)
  s.files.push(...documents)
  s.owner = 'assistant'
  s.stage = 'review'
  s.draft = null
  delete s.draftQuestions
  delete s.verification
  delete s.manual
  delete s.returned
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
    staged,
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
  requireThat(
    !TERMINAL.includes(s.stage) || (pendingNotice(s) && (action.type === 'notify' || action.type === 'flag')),
    'A decision has already been recorded.',
    409,
  )
  requireThat(
    role === s.owner && role !== 'auditor',
    'Switch to the assigned reviewer to take this action.',
    403,
  )
  const latest = s.messages.at(-1)!
  const write = (title: string, memo: string, changes: string[] = []) =>
    record(previous, s, role, time, title, memo, changes, staged)
  if (action.type === 'keepEvidence') {
    s.research = await createNote(s, role, time, action.journal, action.chosen)
    return write(
      'AI evidence linked',
      'Reviewer kept excerpts from the local MiniLM run on revision ' +
        action.journal.revision +
        '. Verification and authority checks are unchanged.',
      s.research.chosen.map((id) => 'Source · ' + id),
    )
  }
  if (action.type === 'scan') {
    requireThat(
      role === 'assistant' && s.stage === 'review' && !hasOpenHold(s),
      'Only the assigned assistant can confirm the scans on an open file.',
      403,
    )
    const { form, grid } = readScans(s, action.files)
    s.files = s.files.map((f) => {
      const d = [form, grid].find((d) => d.id === f.id)
      if (!d) return f
      return {
        ...d,
        scan: {
          by: 'assistant' as const,
          time,
          engine: SCAN_ENGINE,
          rows: action.files.find((x) => x.id === f.id)!.rows,
          keyedCurrency: action.files.find((x) => x.id === f.id)?.keyedCurrency,
          originalIssue: f.problems.join(' '),
        },
      }
    })
    s.draft = null
    delete s.draftQuestions
    s.analysis = analyze(s)
    return write(
      'Assistant checked four scanned pages',
      'Compared the local transcription with both original PDFs. Original scans remain on file.',
      [
        'Application · p. 2 · ' + usd(form.application!.value),
        ...grid.sheet!.sites.map((r) => r.address + ' · ' + usd(r.amount) + ' · schedule p. 2'),
        ...(action.files.some((x) => x.keyedCurrency)
          ? ['The assistant transcribed the currency from page 1 after two OCR readings.']
          : []),
        form.application!.value === grid.sheet!.total
          ? 'A handoff and an independent check of the total are still required.'
          : 'Amounts conflict. Obtain a corrected copy before handoff.',
      ],
    )
  }
  if (action.type === 'notify') {
    const signed = s.decisions.at(-1)
    requireThat(
      pendingNotice(s) &&
        signed &&
        signed.receipt === action.receipt &&
        signed.by === role &&
        signed.action !== 'refer',
      'Only the person who recorded this decision may approve the response.',
      403,
    )
    requireThat(
      s.verification &&
        !hasOpenHold(s) &&
        !s.analysis.problems.length &&
        signed.amount === s.verification.value &&
        signed.basis === (await evidenceDigest(s)),
      'This decision no longer matches the reviewed file.',
      409,
    )
    requireThat(
      signed.action !== 'decline' || action.note.length >= 12,
      'Write a broker-facing explanation of the decline.',
    )
    s.notification = {
      by: signed.by,
      turn: latest.number,
      to: latest.sender,
      subject: subjectFor(s),
      time,
      body: notificationText(s, action.note),
      note: action.note,
      receipt: action.receipt,
      outcome: signed.action,
      basis: signed.basis,
    }
    return write('Decision response recorded for simulated broker', s.notification.body, [
      'Approved by ' + PEOPLE[signed.by].name + ' for ' + action.receipt + '.',
      'No external delivery.',
    ])
  }
  if (action.type === 'flag') {
    requireThat(
      !hasOpenHold(s) &&
        (s.stage !== 'manual' || (role === 'underwriter' && specialistTargets(s)?.kind === 'reading')),
      'A pause or specialist review is already in progress.',
    )
    const underReview =
      s.stage === 'manual' && role === 'underwriter'
        ? specialistTargets(s)?.refs.find((r) => r.field === action.line)
        : undefined
    const origin = underReview ? s.messages[Number(underReview.file.slice(5)) - 1] : latest
    requireThat(
      origin && (underReview || validLine(latest, action.line)),
      'Select a flagged line or an unquoted line from the latest broker message.',
    )
    requireThat(
      !s.readingFlags?.some((f) => f.line === action.line && f.kind === action.kind),
      'This instruction was already flagged.',
    )
    const hadHandoff = !!s.verification
    ;(s.readingFlags ??= []).push({
      turn: origin.number,
      kind: action.kind,
      line: action.line,
      reason: action.reason,
      by: role,
      at: time,
    })
    s.stage = 'review'
    s.owner = 'assistant'
    delete s.verification
    delete s.manual
    delete s.returned
    delete s.draftQuestions
    s.draft = null
    s.analysis = analyze(s)
    return write(
      action.kind === 'hold' ? 'Reviewer recorded a broker pause' : 'Broker instruction flagged by reviewer',
      action.reason,
      [
        'Source · ' + action.line + '. Original reader output retained.',
        ...(hadHandoff ? ['The earlier handoff is no longer current. A new review is required.'] : []),
      ],
    )
  }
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
    delete s.draftQuestions
    s.manual = { by: role, time, reason: action.reason }
    return write('Manual check requested', action.reason, [
      'Assigned to ' + PEOPLE.underwriter.name + ' with unresolved evidence. No quote authority.',
    ])
  }
  if (action.type === 'interpret') {
    const target = specialistTargets(s)
    requireThat(
      s.stage === 'manual' && role === 'underwriter' && !hasOpenHold(s),
      'Only the assigned second reader can make this check.',
      403,
    )
    requireThat(
      target && target.kind === action.kind && target.refs.some((r) => r.field === action.line),
      'Check the exact unresolved wording.',
      409,
    )
    ;(s.specialist ??= []).push({
      by: role,
      time,
      turn: latest.number,
      line: action.line,
      items:
        target.kind === 'reading' ? ['communication-' + action.line.split('.')[0].slice(1)] : target.items,
      files: reviewSources(s),
      reason: action.reason,
    })
    s.stage = 'review'
    s.owner = 'assistant'
    delete s.manual
    s.returned = action.reason
    s.analysis = analyze(s)
    return write(
      target.kind === 'reading'
        ? 'Message reviewed as administrative'
        : 'Occupancy disclosure retained for senior referral',
      action.reason,
      ['Source · ' + action.line, 'Assistant verification remains required. No decision recorded.'],
    )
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
    requireThat(!specialistTargets(s), 'Check the broker message with another reader before contact.', 409)
    const plan = brokerPlan(s, time)
    requireThat(
      role === 'assistant' && (s.stage === 'review' || (s.stage === 'waiting' && plan.reminder)),
      'A reminder needs an outstanding request that has reached the follow-up date.',
      403,
    )
    requireThat(
      !unresolved(s).some((m) => m.reading.intent === 'hold'),
      'The broker asked to pause. Check for a release before further contact.',
    )
    requireThat(!plan.comparing, 'Select the current documents before requesting anything else.')
    requireThat(
      !plan.deferred || plan.toAsk.length,
      'This item is already requested or promised. Wait for the follow-up date.',
    )
    const ids = action.questionIds ?? plan.toAsk.filter((q) => action.body.includes(q.ask)).map((q) => q.id)
    const tracked = plan.toAsk.filter((q) => ids.includes(q.id))
    requireThat(tracked.length === ids.length, 'Only open questions may be attached to a broker request.')
    requireThat(!plan.reminder || tracked.length, 'Choose the outstanding items this reminder covers.')
    if (action.type === 'draft') {
      s.draftQuestions = ids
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
      questions: tracked,
      reminder: plan.reminder,
    })
    s.stage = 'waiting'
    s.analysis = analyze(s)
    s.draft = null
    delete s.draftQuestions
    return write(
      plan.reminder ? 'Follow-up recorded for simulated broker' : 'Request sent to simulated broker',
      action.body,
      [...tracked.map((q) => 'Requested · ' + q.title), 'No external email was sent.'],
    )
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
      for (const row of compareFiles(old, next).slice(0, 12))
        changes.push(row.label + ' · ' + row.values.map((v) => v.text).join(' → '))
      s.retired.push(old.id)
    }
    s.draft = null
    delete s.draftQuestions
    s.analysis = analyze(s)
    return write('Current versions confirmed', action.reason, changes)
  }
  if (action.type === 'release') {
    requireThat(
      role === 'assistant' && s.stage === 'review' && releaseChoices(s).some((l) => l.id === action.line),
      'An explicit, later written release is required.',
    )
    s.release = { turn: latest.number, line: action.line, at: time, by: role, reason: action.reason }
    s.draft = null
    delete s.draftQuestions
    s.analysis = analyze(s)
    return write('Broker pause lifted', action.reason, [
      'Released by ' + action.line + '. Other evidence checks remain in place.',
    ])
  }
  if (action.type === 'scope') {
    requireThat(
      role === 'assistant' && s.stage === 'review' && s.analysis.problems.some((p) => p.group === 'scope'),
      'There are no open message flags to resolve.',
    )
    const gate = scopeGate(s)
    requireThat(gate.allowed, gate.reason)
    requireThat(
      gate.choices.some((l) => l.id === action.line),
      'Choose the current, unquoted broker confirmation that resolves this issue.',
    )
    if (hasOpenHold(s))
      requireThat(
        releaseChoices(s).some((t) => t.id === action.line),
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
    delete s.draftQuestions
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
      AMOUNT_MISMATCH,
    )
    requireThat(
      renewalMatches(sheet, action.renewalCheck),
      'Check the column for this policy year and re-enter the individual location value from that column.',
    )
    const comparison = comparePeriods(sheet)
    const basis = await evidenceDigest(s)
    const residual = remainingLines(s).map((r) => r.ref.field)
    requireThat(
      residual.length
        ? action.mailReview &&
            residual.length === action.mailReview.lines.length &&
            residual.every((k) => action.mailReview!.lines.includes(k))
        : !action.mailReview,
      'Read each highlighted line, confirm it does not change the risk or permission to proceed, and record why. Flag any uncertainty first.',
    )
    const prepared = briefFor(s, action.line, action.mailReview)
    requireThat(
      prepared && !missingCitations(s, prepared).length,
      'A decision brief could not be grounded in the selected evidence.',
    )
    if (action.evidence) {
      s.research = await createNote(
        previous.state,
        role,
        time,
        action.evidence.journal,
        action.evidence.chosen,
      )
    }
    s.verification = {
      brief: prepared,
      ...(action.mailReview ? { mailReview: action.mailReview } : {}),
      ...(action.renewalCheck ? { renewalCheck: action.renewalCheck } : {}),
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
    delete s.draftQuestions
    delete s.returned
    return write(
      'Verified and handed to underwriting',
      action.note || 'Confirmed the current forms and broker instruction.',
      [
        usd(action.value) + ' verified against both sources.',
        ...(action.renewalCheck && comparison
          ? [
              'Renewal · ' +
                comparison.proposed.title +
                ' at ' +
                action.renewalCheck.header +
                ' · ' +
                comparison.focus.site.address +
                ' verified at ' +
                action.renewalCheck.cell +
                ' · ' +
                usd(action.renewalCheck.amount),
              comparison.note,
            ]
          : []),
        ...(action.mailReview
          ? ['Assistant check · ' + action.mailReview.lines.join(', ') + ' · ' + action.mailReview.reason]
          : []),
        'Email evidence · ' + action.line,
        ...(s.research ? ['Linked AI sources · ' + s.research.chosen.join(', ')] : []),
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
      !!reviewedSheet(s) &&
      renewalMatches(reviewedSheet(s)!, s.verification.renewalCheck) &&
      (!s.verification.brief ||
        JSON.stringify(s.verification.brief) === JSON.stringify(briefFor(s, s.verification.evidence))) &&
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
  if (hasScans(s))
    requireThat(
      action.scanCheck === amount,
      'Read both scans and confirm the insured value independently before recording a decision.',
    )
  else requireThat(action.scanCheck == null, 'There are no scanned amounts on this file.')
  requireThat(!action.to || action.action === 'refer', 'Only a referral can change the reviewer.')
  const cited = action.cite ? factsForDecision(s.verification, action.cite) : undefined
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
    ...(cited ? { cited } : {}),
    amount,
    ...(action.scanCheck ? { scanCheck: action.scanCheck } : {}),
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
      ...(action.scanCheck ? ['Independent check against original scans · ' + usd(action.scanCheck)] : []),
      ...(action.exceptionApproval ? ['Exception approval · ' + action.exceptionApproval] : []),
      ...(receipt
        ? ['Simulated policy record ' + receipt + ' created.', 'The broker response still needs approval.']
        : ['Assigned to ' + PEOPLE[s.owner].name + '.']),
    ],
  )
}
