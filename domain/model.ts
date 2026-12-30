export const REVIEW_DATE = '2026-12-30'
export const AMOUNT_MISMATCH =
  'The amount does not match the application and location rows. Recheck the sources.'
export const GUIDE = {
  version: 'TF-CP-2026.12',
  asOf: REVIEW_DATE,
  activity: ['Wholesale trade', 'Retail trade'],
  states: ['OH', 'IN', 'PA'],
  construction: ['Steel', 'Masonry'],
  years: 5,
  maxAge: 90,
  underwriter: 10_000_000,
  senior: 50_000_000,
} as const
export const PEOPLE = {
  assistant: { name: 'Maya Chen', title: 'Underwriting assistant', short: 'Assistant', initials: 'MC' },
  underwriter: { name: 'James Wilson', title: 'Underwriter', short: 'Underwriter', initials: 'JW' },
  senior: { name: 'Priya Shah', title: 'Senior underwriter', short: 'Senior', initials: 'PS' },
  chief: { name: 'Elena Brooks', title: 'Chief Underwriting Officer', short: 'Chief', initials: 'EB' },
  auditor: { name: 'Oscar Reed', title: 'Compliance reviewer', short: 'Compliance', initials: 'OR' },
} as const
export type Role = keyof typeof PEOPLE
export type Writer = 'underwriter' | 'senior' | 'chief'
export type Coverage = 'Property' | 'GL'
export type Decision = 'quote' | 'decline' | 'refer'
export type Stage = 'review' | 'waiting' | 'manual' | 'underwriting' | 'referred' | 'quoted' | 'declined'
export type Action = 'add' | 'remove' | 'revise'
export type Component = 'building' | 'contents' | 'income' | 'whole'
export type Edit = { site: string; component: Component; action: Action }
export type Intent = 'change' | 'hold' | 'other' | 'unclear' | 'same' | 'manual'
export const INTENTS: Record<Intent, string> = {
  change: 'Change property coverage',
  hold: 'Stop or pause this file',
  same: 'Use the filed schedule',
  other: 'No new scope instruction',
  unclear: 'Clarification needed',
  manual: 'Read manually',
}
export type Reading = {
  intent: Intent
  edits: Edit[]
  lines: string[]
  method: 'rules' | 'astra-cache' | 'frontier' | 'manual'
  explanation: string
  version: string
}
export type Message = {
  id: string
  hash: string
  number: number
  at: string
  from: string
  sender: string
  subject: string
  body: string
  parent?: string
  reading: Reading
  sample?: string
}
export type Mark = { page: number; text: string; x: number; y: number; w: number; h: number }
export type Source = { file: string; field: string }
export type Site = {
  id: string
  address: string
  state: string
  construction: string
  amount: number | null
  cell: string
  stateCell: string
  buildCell: string
  scope?: string
  scopeCell?: string
  excludedBuilding?: string
  fields?: Partial<Record<Component, { amount: number; cell: string }>>
}
export type Cell = { r: string; value: string; formula?: string }
export type Sheet = {
  title: string
  factor: number
  rows: Cell[][]
  sites: Site[]
  total: number | null
  printed: number | null
  totalRef: string
  extraSheets: string[]
  optionalLastSite?: { id: string; sum: number }
}
export type Application = {
  term: string
  lines: Coverage[]
  industry: string
  value: number | null
  broker: string
  gl: number | null
  aggregate: number | null
  sales: number | null
  allocations?: { site: string; name: string; value: number; field: string }[]
}
export type History = {
  issued: string
  spans: [string, string][]
  lines: Coverage[]
  claims: number | null
  incurred: number | null
  status: string
  description: string
  date: string
  policy: string
}
export type DocKind = 'application' | 'schedule' | 'history' | 'unsupported'
export const DOC_TYPES = {
  application: 'Application',
  schedule: 'Location schedule',
  history: 'Claims history',
  unsupported: 'Manual review',
}
export type DocumentFile = {
  id: string
  name: string
  size: number
  type: 'pdf' | 'xlsx' | 'other'
  mail: number
  index: number
  kind: DocKind
  insured: string
  problems: string[]
  marks: Record<string, Mark>
  pages?: number
  application?: Application
  sheet?: Sheet
  history?: History
}
export type Finding = {
  code: string
  title: string
  detail: string
  ask: string
  group: 'files' | 'value' | 'history' | 'scope' | 'guide' | 'locations'
  refs: Source[]
  exception?: boolean
  internal?: boolean
}
export type Analysis = {
  insured: string
  problems: Finding[]
  exceptions: Finding[]
  amount: number | null
  minimum: Writer | null
  recommendation: string
  guide: string
  asOf: string
  draft: string
  historyYears: number | null
  age: number | null
  checks: { name: string; result: string; detail: string }[]
}
export type Verification = {
  by: Role
  time: number
  value: number
  note: string
  instruction: Intent
  evidence: string
  basis: string
  confirmed: string[]
  resolved: number[]
}
export type RecordAction = {
  action: Decision
  by: Writer
  to?: Writer
  time: number
  reason: string
  exceptionApproval?: string
  receipt?: string
  amount: number
  guidance: string
  basis: string
}
export type Sent = { to: string; subject: string; body: string; time: number; by: Role; turn: number }
export type Submission = {
  id: string
  received: number
  rev: number
  stage: Stage
  owner: Role
  messages: Message[]
  files: DocumentFile[]
  retired: string[]
  draft: string | null
  sent: Sent[]
  analysis: Analysis
  verification?: Verification
  decisions: RecordAction[]
  updated: number
  returned?: string
  example?: string
  sandboxSeed?: boolean
  manual?: { by: Role; time: number; reason: string }
  scopeReview?: {
    turn: number
    at: number
    reason: string
    line: string
    by: Role
    excluded?: { site: string; sheetId: string }
  }
}
export type EventRecord = {
  caseId: string
  revision: number
  time: number
  title: string
  memo: string
  by: Role | 'intake'
  stage: Stage
  actor: string
  sources: string[]
  recommendation: string
  guide: string
  digest: string
  previous: string
  changes: string[]
  staged?: boolean
}
export type Snapshot = { state: Submission; event: EventRecord }
export type Desk = {
  role: Role
  items: Submission[]
  events: EventRecord[]
  run: string
  samples: SampleChoice[]
}
export type SampleChoice = {
  key: string
  title: string
  note: string
  replies?: { key: string; label: string }[]
}
export const TERMINAL: Stage[] = ['quoted', 'declined']
export const RANK: Record<Writer, number> = { underwriter: 1, senior: 2, chief: 3 }
export function writerFor(value: number): Writer {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid insured amount')
  return value <= GUIDE.underwriter ? 'underwriter' : value <= GUIDE.senior ? 'senior' : 'chief'
}
export function activeFiles(s: Pick<Submission, 'files' | 'retired'>) {
  return s.files.filter((f) => !s.retired.includes(f.id))
}
export function current(s: Pick<Submission, 'files' | 'retired'>, kind: DocKind) {
  const found = activeFiles(s).filter((f) => f.kind === kind)
  return found.length === 1 ? found[0] : undefined
}
export function usd(v: number | null | undefined) {
  return v == null ? 'Unconfirmed' : '$' + v.toLocaleString('en-US')
}
export function millions(v: number) {
  return v % 1_000_000 === 0 ? '$' + v / 1_000_000 + 'M' : usd(v)
}
export function availableTarget(s: Submission): Writer | null {
  if (s.owner === 'underwriter') return s.analysis.minimum === 'chief' ? 'chief' : 'senior'
  if (s.owner === 'senior') return 'chief'
  return null
}
export function status(s: Submission): { label: string; tone: string } {
  if (s.stage === 'waiting') return { label: 'Awaiting broker', tone: 'purple' }
  if (s.stage === 'manual') return { label: 'Manual review', tone: 'purple' }
  if (s.stage === 'underwriting') return { label: 'With underwriter', tone: 'blue' }
  if (s.stage === 'referred') return { label: 'Referred', tone: 'purple' }
  if (s.stage === 'declined') return { label: 'Declined', tone: 'gray' }
  if (s.stage === 'quoted') return { label: 'Quote approved', tone: 'green' }
  if (s.returned) return { label: 'Returned', tone: 'orange' }
  if (s.messages.length > 1 && s.analysis.problems.length) return { label: 'Broker replied', tone: 'blue' }
  if (s.analysis.problems.length) return { label: 'Needs attention', tone: 'orange' }
  if (s.analysis.exceptions.length) return { label: 'Guide exception', tone: 'orange' }
  return { label: 'Ready to verify', tone: 'green' }
}
export function source(file: DocumentFile, field: string): Source {
  return { file: file.id, field }
}
export function lines(m: Pick<Message, 'body' | 'subject' | 'number'>) {
  const prefix = 'M' + m.number + '.'
  return [
    { id: prefix + 'S', text: m.subject },
    ...m.body.split(/\r?\n/).map((text, i) => ({ id: prefix + (i + 1), text: text.trim() })),
  ].filter((x) => x.text)
}
export class DeskError extends Error {
  constructor(
    message: string,
    readonly status = 422,
  ) {
    super(message)
  }
}
export function requireThat(value: unknown, msg: string, code = 422): asserts value {
  if (!value) throw new DeskError(msg, code)
}
export async function sha(raw: Uint8Array | string) {
  const data = typeof raw === 'string' ? new TextEncoder().encode(raw) : new Uint8Array(raw)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
}
export function bufTo64(bytes: Uint8Array) {
  let txt = ''
  for (let i = 0; i < bytes.length; i += 8192) txt += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(txt)
}
export function from64(s: string) {
  return Uint8Array.from(atob(s), (x) => x.charCodeAt(0))
}
