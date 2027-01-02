import { canImport, MAIL_BYTES, MAIL_COUNT, type Arrival, type MailPlan } from '../domain/inbox'
import { settled } from '../domain/delivery'
import { DeskError, requireThat, sha, type Submission, type Snapshot } from '../domain/model'
import { envelope } from './mail'
import { openSubmission, receive } from './workflow'
import type { ModelPort } from './language'
import type { Store } from './store'

type Incoming = Pick<Arrival, 'slot' | 'subject' | 'sender'> & {
  hash: string
  contentHash: string
  id: string
  parent?: string
  looksLikeReply: boolean
  references: string[]
}

const hint = (x: Incoming) => ({ slot: x.slot, subject: x.subject, sender: x.sender })
const caseName = (hash: string) => 'TF-' + hash.slice(0, 12).toUpperCase()
function knownMessages(items: Submission[]) {
  return items.flatMap((s) =>
    s.messages.map((m) => ({
      id: m.id,
      contentHash: m.contentHash ?? m.hash,
      target: s.id,
      revision: s.rev,
      latest: s.messages.at(-1)!.id === m.id,
      sender: s.messages[0].sender,
      count: s.messages.length,
      closed: settled(s),
      verified: !!s.verification,
    })),
  )
}

/** Inspect mail identifiers before opening any case. A duplicate subject, a
 * familiar name, or a single matching address never authorizes a reply. */
export async function planInbox(files: Uint8Array[], items: Submission[], run: string): Promise<MailPlan> {
  requireThat(files.length && files.length <= MAIL_COUNT, 'Select one to ten email files.')
  requireThat(files.reduce((s, f) => s + f.length, 0) <= MAIL_BYTES, 'Keep the batch within 3 MB.')
  const known = knownMessages(items)
  const rows: Arrival[] = []
  const rawHashes: string[] = []
  const mail: Incoming[] = []
  for (const [slot, bytes] of files.entries()) {
    try {
      const { hash, contentHash, id, sender, mail: parsed } = await envelope(bytes)
      rawHashes.push(hash)
      const subject = parsed.subject?.trim() || '(No subject)'
      mail.push({
        slot,
        id,
        hash,
        contentHash,
        sender,
        subject,
        parent: parsed.inReplyTo?.trim(),
        references: parsed.headers
          .filter((h) => h.key === 'references')
          .flatMap((h) => h.value.match(/<[^<>\s]+>/g) ?? ['unverified']),
        looksLikeReply:
          /^(?:re|fw|fwd|aw|sv)\s*:/i.test(subject) ||
          parsed.headers.some((h) => ['in-reply-to', 'references'].includes(h.key)),
      })
    } catch (e) {
      if (!(e instanceof DeskError)) throw e
      rows.push({ slot, route: 'review', subject: 'Cannot match this email', sender: '', reason: e.message })
      rawHashes.push(await sha(bytes))
    }
  }
  const review = (x: Incoming, reason: string, caseId?: string) =>
    rows.push({ ...hint(x), route: 'review', reason, ...(caseId ? { caseId } : {}) })
  const pending = new Set<Incoming>()
  const conflicts = new Set<string>()
  for (const x of mail) {
    const old = known.filter((m) => m.contentHash === x.contentHash)
    if (old.length) {
      rows.push({
        ...hint(x),
        route: 'duplicate',
        reason: 'Already in the inbox.',
        ...(old.length === 1 ? { caseId: old[0].target } : {}),
      })
    } else if (
      mail.some((m) => m.id === x.id && m.contentHash !== x.contentHash) ||
      known.some((m) => m.id === x.id)
    ) {
      conflicts.add(x.id)
      review(x, 'Different emails share this message ID. Verify the originals.')
    } else if (mail.some((m) => m.slot < x.slot && m.contentHash === x.contentHash)) {
      rows.push({
        ...hint(x),
        route: 'duplicate',
        reason: 'Repeated in this batch. Only the first copy is considered.',
      })
    } else if (!x.parent && x.looksLikeReply) {
      review(x, 'This looks like a reply or forward without a direct parent. Check the thread.')
    } else pending.add(x)
  }
  // Do not use a reply's position in the picker or Date header to choose which
  // of two competing corrections is authoritative.
  const branched = new Set(
    [...pending].filter((x) => x.parent && [...pending].some((y) => x !== y && x.parent === y.parent)),
  )
  let room = 40 - items.length
  while (pending.size) {
    const remaining = pending.size
    for (const x of pending) {
      if (x.parent && conflicts.has(x.parent)) {
        review(x, 'Conflicting versions of the parent email. Verify the thread before linking it.')
      } else if (branched.has(x)) {
        review(x, 'Two replies target the same message. Check their order and contents first.')
      } else if (!x.parent) {
        const target = caseName(x.hash)
        if (room <= 0 || known.some((m) => m.target === target)) {
          review(x, 'No room for a new case in this workspace. Review separately.')
        } else {
          room--
          rows.push({
            ...hint(x),
            route: 'new',
            caseId: target,
            revision: 0,
            reason: 'Open a separate submission.',
          })
          known.push({
            id: x.id,
            target,
            contentHash: x.contentHash,
            revision: 1,
            sender: x.sender,
            latest: true,
            count: 1,
            closed: false,
            verified: false,
          })
        }
      } else {
        const possible = known.filter((m) => m.id === x.parent)
        if (!possible.length) continue
        const match = possible[0]
        if (possible.length !== 1)
          review(x, 'The parent appears in multiple cases. Choose the correct file manually.')
        else if (
          x.references.length &&
          (x.references.at(-1) !== x.parent ||
            x.references.some((id) => !known.some((m) => m.id === id && m.target === match.target)))
        )
          review(x, 'The reference chain conflicts with this thread. Check the original headers.')
        else if (match.sender !== x.sender)
          review(x, 'The sender differs from the original broker. Verify the source.')
        else if (!match.latest)
          review(x, 'A later message is already on file. Check the thread.', match.target)
        else if (match.closed)
          review(x, 'This case is closed. Ask the reviewer how to handle the update.', match.target)
        else if (match.count >= 14 || match.revision >= 100)
          review(x, 'This case has reached the demo limit.', match.target)
        else {
          rows.push({
            ...hint(x),
            route: 'reply',
            caseId: match.target,
            revision: match.revision,
            withdraws: match.verified,
            reason: match.verified
              ? 'Withdraw the existing handoff and rerun checks.'
              : 'Matches the broker and most recent message.',
          })
          match.latest = false
          known.push({
            ...match,
            id: x.id,
            contentHash: x.contentHash,
            latest: true,
            revision: match.revision + 1,
            count: match.count + 1,
            verified: false,
          })
        }
      }
      pending.delete(x)
    }
    if (remaining === pending.size) {
      for (const x of pending)
        review(x, 'Original message missing or unresolved. Include the original thread to match this reply.')
      break
    }
  }
  const key = await sha(JSON.stringify({ run, rawHashes, rows }))
  return { key, applied: false, rows }
}

type InboxStore = Pick<Store, 'latest' | 'history' | 'preserve' | 'save' | 'session'>

/** Re-plan on the server at commit. Each accepted message has its own
 * revision. If a save is uncertain, report it and do not retry it. */
export async function importInbox(db: InboxStore, files: Uint8Array[], confirm?: string, port?: ModelPort) {
  const { actor, run } = db.session
  requireThat(actor === 'assistant', 'Switch to the assistant to process mail.', 403)
  const plan = await planInbox(files, (await db.latest()).items, run)
  if (!confirm) return plan
  requireThat(plan.key === confirm, 'The mail or destination changed. Preview the batch again.', 409)
  const failed = new Set<string>()
  let uncertain = false
  for (const row of plan.rows) {
    if (!canImport(row)) continue
    const id = row.caseId!,
      rev = row.revision!,
      bytes = files[row.slot]
    if (uncertain || failed.has(id)) {
      row.route = 'review'
      row.reason = 'Skipped after an earlier issue. Check the inbox before retrying.'
      continue
    }
    try {
      let next: Snapshot
      if (row.route === 'new') {
        next = await openSubmission(bytes, id, Date.now(), undefined, false, port)
      } else {
        const current = (await db.history(id)).at(-1)!
        requireThat(
          current.state.rev === rev,
          'This case changed after preview. Check the latest revision.',
          409,
        )
        next = await receive(
          current,
          bytes,
          actor,
          Math.max(current.event.time + 1, Date.now()),
          undefined,
          port,
        )
      }
      const m = next.state.messages.at(-1)!
      await db.preserve(m, bytes)
      await db.save(next, rev)
      row.saved = true
      row.reason =
        next.state.analysis.insured +
        ' · ' +
        (next.state.analysis.problems[0]?.title ?? 'Ready for verification')
    } catch (error) {
      failed.add(id)
      row.route = 'review'
      if (error instanceof DeskError) row.reason = error.message
      else {
        row.uncertain = uncertain = true
        row.reason = 'Save status unknown. Check the case before trying again.'
      }
    }
  }
  plan.applied = true
  return plan
}
