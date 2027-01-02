import { current, PEOPLE, TERMINAL, type Sent, type Submission, type Writer } from './model'
export type Notification = Sent & {
  by: Writer
  outcome: 'quote' | 'decline'
  receipt: string
  basis: string
  note: string
}
export function pendingNotice(s: Submission) {
  const final = s.decisions.at(-1)
  return !!(
    TERMINAL.includes(s.stage) &&
    final?.receipt &&
    !s.notification &&
    s.verification &&
    final.basis === s.verification.basis
  )
}
export function settled(s: Submission) {
  return TERMINAL.includes(s.stage) && !pendingNotice(s)
}
export function externalMessages(s: Submission) {
  return s.notification ? [...s.sent, s.notification] : s.sent
}
export function firstContact(s: Submission) {
  return s.sent[0]?.time ?? s.notification?.time
}
/** Only a separately approved, current underwriting answer qualifies in this demo. */
export function firstResponse(s: Submission) {
  const n = s.notification,
    d = s.decisions.at(-1)
  if (!n || !d?.receipt || !s.verification || !TERMINAL.includes(s.stage)) return
  if (
    n.receipt !== d.receipt ||
    n.outcome !== d.action ||
    n.by !== d.by ||
    n.basis !== d.basis ||
    n.basis !== s.verification.basis ||
    n.time < d.time ||
    n.turn !== s.messages.length ||
    n.time < s.received
  )
    return
  return n.time
}
/** Generate the external wording from the signed decision only. Do not expose
 * personal notes, internal guide exceptions, a rate or a promise of cover. */
export function notificationText(s: Submission, note = '') {
  const final = s.decisions.at(-1)
  if (!final?.receipt || !TERMINAL.includes(s.stage)) return ''
  const name = s.messages[0].from.split(' ')[0]
  const firm = s.analysis.insured
  const lines =
    current(s, 'application')
      ?.application?.lines.map((x) => (x === 'GL' ? 'general liability' : 'commercial property'))
      .join(' and ') ?? 'insurance'
  return [
    name && !name.includes('.') ? 'Hi ' + name + ',' : 'Hello,',
    'Thank you for sending the ' + lines + ' submission for ' + firm + '.',
    final.action === 'quote'
      ? 'Our underwriting team has approved preparing a quote. We will follow up separately with proposed terms. This message does not bind coverage.'
      : 'We have completed our review and are unable to offer a quote for this submission.',
    note.trim(),
    'Regards,\n' + PEOPLE[final.by].name + '\nTarnfield Commercial Insurance',
  ]
    .filter(Boolean)
    .join('\n\n')
}
export function brokerLog(s: Submission) {
  return externalMessages(s).map((m, i) => ({
    id: s.id + '-OUT-' + (i + 1),
    simulated: true,
    sentAt: new Date(m.time).toISOString(),
    role: m.by,
    approvedBy: PEOPLE[m.by].name,
    to: m.to,
    subject: m.subject,
    body: m.body,
    inReplyTo: s.messages[m.turn - 1].id,
    decisionReceipt: 'receipt' in m ? m.receipt : undefined,
    purpose: 'outcome' in m ? m.outcome : m.reminder ? 'reminder' : 'request',
    questions: m.questions?.map((q) => q.title) ?? [],
  }))
}
