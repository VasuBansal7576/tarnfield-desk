import { PEOPLE, requireThat, sha, type Snapshot, type Submission } from './model'
import { brokerLog } from './delivery'
import { policyFields, policyRecord } from './policy'

export const actions = {
  prefill: 'Verified fields entered',
  refer: 'Reviewer changed',
  withdraw: 'Previous record withdrawn',
  decision: 'Human decision recorded',
  request: 'Information requested',
  reminder: 'Follow-up recorded',
  response: 'Decision response recorded',
} as const
export type Kind = keyof typeof actions
export type Receipt = {
  kind: Kind
  destination: 'policy' | 'outbox'
  reference: string
  replaces?: string
  sha256: string
}
function change(before: Submission | undefined, s: Submission): Kind | undefined {
  if (s.notification && !before?.notification) return 'response'
  if (s.sent.length > (before?.sent.length ?? 0)) return s.sent.at(-1)!.reminder ? 'reminder' : 'request'
  if (before?.verification && !s.verification) return 'withdraw'
  if (!before?.verification && s.verification) return 'prefill'
  if (s.decisions.length > (before?.decisions.length ?? 0))
    return s.decisions.at(-1)!.action === 'refer' ? 'refer' : 'decision'
}
function receiptFields(s: Submission, kind: Kind) {
  if (kind === 'decision') return policyRecord(s)
  if (kind === 'withdraw')
    return {
      schema: 'tarnfield.withdrawal.v1',
      usable: false,
      at: new Date(s.updated).toISOString(),
      instruction: 'Invalidate the earlier entry. Wait for a new verified handoff.',
    }
  if (kind === 'prefill' || kind === 'refer')
    return {
      schema: 'tarnfield.policy-entry.v1',
      ...policyFields(s),
      assignedTo: PEOPLE[s.owner].name,
      status: s.stage,
    }
  // Nothing else from the internal file goes into the simulated mail queue.
  const item = brokerLog(s).at(-1)
  requireThat(item, 'The approved message is unavailable.', 409)
  return item
}
export function packageFor(s: Submission, receipt: Omit<Receipt, 'sha256'>) {
  const { kind, destination, reference, replaces } = receipt
  return {
    simulation: true,
    caseId: s.id,
    revision: s.rev,
    destination,
    kind,
    reference,
    ...(replaces ? { replaces } : {}),
    fields: receiptFields(s, kind),
  }
}
export type Package = ReturnType<typeof packageFor>
export type Delivery = { source: string; payload: Package }
export async function transferFor(
  previous: Snapshot | undefined,
  s: Submission,
): Promise<Receipt | undefined> {
  const kind = change(previous?.state, s)
  if (!kind) return
  const mail = ['request', 'reminder', 'response'].includes(kind)
  const reference = mail
    ? brokerLog(s).at(-1)!.id
    : kind === 'decision'
      ? s.decisions.at(-1)!.receipt!
      : (kind === 'withdraw' ? 'VOID-' : 'ENTRY-') + s.id + '-' + s.rev
  const earlier = previous?.event.transfer
  const meta: Omit<Receipt, 'sha256'> = {
    kind,
    destination: mail ? 'outbox' : 'policy',
    reference,
    ...(!mail && earlier?.destination === 'policy' && previous?.state.verification
      ? { replaces: earlier.reference }
      : {}),
  }
  return { ...meta, sha256: await sha(JSON.stringify(packageFor(s, meta))) }
}
/** Check every received row against the transition and the linked journal,
 * including withdrawals. An absent row must never be reported as a successful write. */
export async function verifyDeliveries(history: Snapshot[], rows: Delivery[]) {
  let n = 0
  for (const [index, { state, event }] of history.entries()) {
    const expected = await transferFor(history[index - 1], state)
    requireThat(
      JSON.stringify(expected) === JSON.stringify(event.transfer),
      'Receipt and case transition disagree.',
      409,
    )
    if (!expected) continue
    const row = rows[n++]
    requireThat(
      row && row.source === event.digest && (await sha(JSON.stringify(row.payload))) === expected.sha256,
      'The policy or outbox copy does not match the reviewed file.',
      409,
    )
  }
  requireThat(n === rows.length, 'There is an unexpected policy or outbox copy.', 409)
}
