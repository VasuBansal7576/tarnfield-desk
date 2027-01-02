'use client'
import { scanCandidates } from '../domain/scan'
import { specialistTargets } from '../domain/secondLook'
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import {
  ScanSearch,
  ChevronRight,
  Check,
  TriangleAlert,
  FileText,
  Sheet,
  FileQuestion,
  X,
  LoaderCircle,
  Mail,
  MessagesSquare,
  CopyCheck,
  PenLine,
  FileClock,
  ClipboardCheck,
  MailPlus,
  History,
  Users,
  ShieldCheck,
} from 'lucide-react'
import {
  current,
  PEOPLE,
  DOC_TYPES,
  activeFiles,
  status,
  usd,
  TERMINAL,
  type Desk,
  type Submission,
  type DocumentFile,
  type Source,
  type Role,
  type Message,
} from '../domain/model'
import { pendingNotice } from '../domain/delivery'
import { brokerPlan } from '../domain/requests'
import { canClearScope, exclusionOffer, unresolved, releaseChoices } from '../domain/scope'

import type { MailPlan } from '../domain/inbox'

export type Area = 'inbox' | 'records' | 'activity'
export type Tab = 'overview' | 'agent' | 'files' | 'mail' | 'history'
export type Panel =
  | 'role'
  | 'new'
  | 'reply'
  | 'draft'
  | 'versions'
  | 'scope'
  | 'handoff'
  | 'decision'
  | 'return'
  | 'guide'
  | 'appetite'
  | 'reset'
  | 'analysis'
  | 'receipt'
  | 'more'
  | 'notify'
  | 'manual'
  | 'priority'
  | 'flag'
  | 'scan'
export type Popup = Panel | null
export type Input =
  | { sample: string }
  | { raw: string }
  | { body: string; sender: string; subject: string; files: { name: string; data: string }[] }
export type RequestBody =
  | { op: 'act'; action: Record<string, unknown> }
  | { op: 'review'; confirmation: Record<string, unknown> }
  | { op: 'role'; target: Role }
  | { op: 'reset' }
  | { op: 'new' | 'reply'; input: Input }
export type Workspace = {
  data: Desk
  now: number
  s: Submission
  tab: Tab
  area: Area
  panel: Popup
  busy: boolean
  error: string
  mobileList: boolean
  seat: Role | null
  pendingUpdate: boolean
  go: (where: Area) => void
  choose: (id: string, tab?: Tab) => void
  open: (p: Popup) => void
  page: (tab: Tab) => void
  inspect: (source: Source | null) => void
  reload: () => void
  fail: (error: string) => void
  batch: (files: File[], confirm?: string) => Promise<MailPlan | undefined>
  run: (what: RequestBody, success: string) => Promise<boolean>
}
export const SessionContext = createContext<Workspace | null>(null)
export function useWorkspace() {
  const v = useContext(SessionContext)
  if (!v) throw Error('Workspace is unavailable')
  return v
}
export const fmtDate = (value: number | string | undefined, year = true) => {
  if (!value) return 'Unconfirmed'
  const d = new Date(value)
  if (isNaN(d.getTime())) return String(value)
  return d.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    year: year ? 'numeric' : undefined,
    timeZone: typeof value === 'string' && value.length === 10 ? 'UTC' : 'America/New_York',
  })
}
export const fmtTime = (value: number | string) =>
  new Date(value).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
  })
export const timestamp = (value: number | string) => [fmtDate(value), fmtTime(value) + ' ET'].join(' · ')
export const shortId = (id: string) => id.slice(0, 10)
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n.charAt(0))
    .join('')
    .toUpperCase()
export const lineNames = (a?: string[]) =>
  a?.map((t) => (t === 'GL' ? 'General liability' : t)).join(' + ') || 'Coverage unconfirmed'
export const fileURL = (s: Submission, ref: Record<string, string | number>) =>
  '/api/file?' +
  new URLSearchParams({
    id: s.id,
    ...Object.fromEntries(Object.entries(ref).map(([k, v]) => [k, String(v)])),
  }).toString()
export const groupName = (s: Submission) =>
  current(s, 'application')?.application?.broker || s.messages[0].from
export const shortNote = (m: Message) =>
  m.body
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(
      (t) => t.length > 12 && !t.startsWith('>') && !/^(hi|dear|hello|thank|regards|best)\b/i.test(t),
    )[0] || m.subject
export const isClosed = (s: Submission) => TERMINAL.includes(s.stage)
export const isHeld = (s: Submission) => unresolved(s).some((m) => m.reading.intent === 'hold')
export const versionOptions = (s: Submission) =>
  activeFiles(s).flatMap((old) => {
    const candidates = activeFiles(s).filter(
      (f) =>
        f.mail > old.mail && f.kind !== 'unsupported' && (f.kind === old.kind || old.kind === 'unsupported'),
    )
    return candidates.length ? [{ old, candidates }] : []
  })
export function nextMove(s: Submission, role: Role, now = s.updated) {
  const probs = s.analysis.problems
  if (pendingNotice(s) && role === s.owner)
    return { key: 'notify', label: 'Review response', Icon: Mail } as const
  if (isClosed(s)) return { key: 'receipt', label: 'View policy record', Icon: ShieldCheck } as const
  if (role === 'auditor') return { key: 'history', label: 'Review history', Icon: History } as const
  if (role !== s.owner)
    return { key: 'role', label: 'Switch to ' + PEOPLE[s.owner].short.toLowerCase(), Icon: Users } as const
  if (s.stage === 'manual') return { key: 'return', label: 'Return findings', Icon: FileClock } as const
  if (role !== 'assistant') return { key: 'decision', label: 'Record decision', Icon: PenLine } as const
  const broker = brokerPlan(s, now)
  if (!broker.paused && specialistTargets(s)?.kind === 'operations')
    return { key: 'manual', label: 'Review occupancy', Icon: ClipboardCheck } as const
  if (!broker.paused && probs.some((p) => p.code === 'unclassified'))
    return { key: 'manual', label: 'Request a second reading', Icon: ClipboardCheck } as const
  if (broker.reminder)
    return { key: 'draft', label: s.draft ? 'Review follow-up' : 'Draft follow-up', Icon: Mail } as const
  if (broker.paused && releaseChoices(s).length)
    return { key: 'scope', label: 'Verify release', Icon: MessagesSquare } as const
  if (s.stage === 'waiting' || (isHeld(s) && !canClearScope(s)))
    return { key: 'reply', label: 'Add broker reply', Icon: MailPlus } as const
  if (probs.some((x) => x.code === 'versions' || x.code === 'unsupported') && versionOptions(s).length)
    return { key: 'versions', label: 'Compare versions', Icon: FileClock } as const
  if (!probs.length) return { key: 'handoff', label: 'Verify & hand off', Icon: ClipboardCheck } as const
  if (probs.some((x) => x.code === 'gl_only' || x.code === 'unsupported') && !isHeld(s))
    return { key: 'manual', label: 'Request manual review', Icon: ClipboardCheck } as const
  if (exclusionOffer(s)) return { key: 'scope', label: 'Review instruction', Icon: MessagesSquare } as const
  if (s.draft || broker.draft)
    return { key: 'draft', label: s.draft ? 'Review draft' : 'Draft request', Icon: Mail } as const
  if (probs.some((p) => p.group === 'scope') && canClearScope(s))
    return { key: 'scope', label: 'Review instruction', Icon: MessagesSquare } as const
  if (s.messages.at(-1)?.reading.intent === 'manual' && !broker.paused && !s.returned)
    return { key: 'manual', label: 'Request manual review', Icon: ClipboardCheck } as const
  return { key: 'reply', label: 'Add broker reply', Icon: MailPlus } as const
}
export function NextButton() {
  const { s, data, open, page, busy, now } = useWorkspace()
  const next = nextMove(s, data.role, now)
  const { key, label, Icon } =
    next.key === 'manual' && scanCandidates(s).length && !brokerPlan(s, now).paused
      ? { key: 'scan' as const, label: 'Read scans locally', Icon: ScanSearch }
      : next
  return (
    <button
      data-testid="next"
      className="btn primary"
      onClick={() => {
        if (key === 'scan') return open('scan')
        const form = document.querySelector<HTMLElement>('[data-current-task="' + key + '"]')
        if (form) {
          form.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
          const input = form.querySelector<HTMLElement>(
            '[data-first], textarea, input:not([type=hidden]), button:not(:disabled)',
          )
          input?.focus({ preventScroll: true })
          form.animate([{ boxShadow: '0 0 0 3px #94b6ee' }, { boxShadow: 'none' }], { duration: 850 })
        } else if (key === 'history') page('history')
        else open(key)
      }}
      disabled={busy}
    >
      <Icon />
      {key === 'draft' && s.analysis.draft ? 'Review request' : label}
    </button>
  )
}
export function DocIcon({ file, small = false }: { file: DocumentFile; small?: boolean }) {
  const Icon = file.type === 'xlsx' ? Sheet : file.type === 'pdf' ? FileText : FileQuestion
  return (
    <span className={'doctype ' + file.type + (small ? ' small' : '')}>
      <Icon aria-hidden="true" />
      {!small && <span>{file.type === 'xlsx' ? 'XLS' : file.type === 'pdf' ? 'PDF' : '?'}</span>}
    </span>
  )
}
export function Chip({
  children,
  tone = 'gray',
  dot = true,
}: {
  children: ReactNode
  tone?: string
  dot?: boolean
}) {
  return (
    <span className={'chip ' + tone}>
      {dot && <i />}
      {children}
    </span>
  )
}
export function Badge({ s }: { s: Submission }) {
  const { label, tone } = status(s)
  return <Chip tone={tone}>{label}</Chip>
}
export function Avatar({ role }: { role: Role }) {
  return <span className={'avatar ' + role}>{PEOPLE[role].initials}</span>
}
export function Brand() {
  return (
    <span className="brand">
      <svg width="34" height="34" viewBox="5 5 30 30" fill="none" aria-hidden="true">
        <path fill="#aff2db" d="M6 8h28l-3.7 7.4H9.7z" />
        <path fill="#45bfaa" d="M11.2 18h8.1v15z" />
        <path fill="#e4f8f1" d="M21 18h8l-8 15z" />
      </svg>
      Tarnfield
    </span>
  )
}
const logos = [
  <g key="maple">
    <path
      d="m3 21 3-16 6 10.4L18 5l3 16"
      stroke="currentColor"
      fill="none"
      strokeLinejoin="round"
      strokeWidth="3.5"
    />
    <path d="M10 4h4l-2 4z" />
  </g>,
  <g key="cedar">
    <path d="m12 2-6 8h3l-6 8h18l-6-8h3z" />
    <path d="M10.5 18h3v4h-3z" />
  </g>,
  <g key="hawthorn">
    <path d="M3 5h6v7l-6 5zm12 14V12l6-5v12zM3 19 21 4V1L3 16zm0 4v-3L21 5v3z" />
  </g>,
  <g key="lake">
    <path d="M2 5q5 0 9 3v13q-5-3-9-3zM22 5q-5 0-9 3v13q5-3 9-3z" />
  </g>,
  <g key="meadow">
    <path d="M2 16C2 6 12 5 21 4c1 16-7 18-15 16l12-13zm0 5L16 9 4 22z" />
  </g>,
  <g key="silver">
    <path d="M3 8 16 3l6 3-13 5zm0 5 13-5 6 3-13 5zm0 5 13-5 6 3-13 5z" />
  </g>,
  <g key="briar">
    <path d="M1 19 10 4l5 9 3-5 6 11h-8L10 9 5 19z" />
  </g>,
  <g key="stave">
    <rect x="3" y="9" width="4" height="12" rx="1" />
    <rect x="10" y="3" width="4" height="18" rx="1" />
    <rect x="17" y="6" width="4" height="15" rx="1" />
  </g>,
  <g key="quarry">
    <path d="M3 8 8 3h9l5 5-10 13zm4 1 5 7 5-7-2-2H9z" fillRule="evenodd" />
    <path d="m13 17 3-2 5 6h-5z" />
  </g>,
  <g key="alder">
    <path d="m2 21 8-18h4l8 18h-4L12 8 6 21z" />
    <circle cx="12" cy="17" r="2.5" />
  </g>,
  <g key="westbrook">
    <path d="M1 5h4l3 10 3-8h2l3 8 3-10h4l-5 15h-4l-2-6-2 6H6z" />
  </g>,
  <g key="juniper">
    <path d="M12 1 6 11l5-1v12h2V10l5 1zM2 8l1 8 7 3-1-6zM22 8l-1 8-7 3 1-6z" />
  </g>,
  <g key="other">
    <path d="M12 2 2 12l10 10 10-10zm0 5 5 5-5 5-5-5z" fillRule="evenodd" />
  </g>,
]
const markKeys = ['T01', 'N01', 'N02', 'N04', 'M01B-1', 'N05', 'N03', 'A14-1', 'T02', 'M06-1', 'N06', 'J01']
export function Mark({ s }: { s: Submission }) {
  const i = markKeys.indexOf(s.example || '')
  return (
    <span className={'org mark' + (i < 0 ? 8 : i)} aria-hidden="true">
      <svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor">
        {logos[i] || logos.at(-1)}
      </svg>
    </span>
  )
}
export function SourceLink({
  refTo,
  label,
  children,
  style = '',
}: {
  refTo: Source
  label?: string
  children?: ReactNode
  style?: string
}) {
  const { s, inspect } = useWorkspace()
  const d = s.files.find((x) => x.id === refTo.file)
  const title = d
    ? d.type === 'xlsx'
      ? refTo.field
      : 'p. ' + (d.marks[refTo.field]?.page || 1)
    : 'Message ' + refTo.file.replace('mail-', '')
  return (
    <button
      type="button"
      title={d ? d.name + ' · ' + title : title}
      className={'sourceLink ' + style}
      onClick={() => inspect(refTo)}
    >
      {children || label || (d ? DOC_TYPES[d.kind] + ' · ' + title : title)}
      <ScanSearch />
    </button>
  )
}
export const docValue = (f: DocumentFile) =>
  f.application
    ? usd(f.application.value)
    : f.sheet
      ? usd(f.sheet.total)
      : f.history
        ? 'Issued ' + fmtDate(f.history.issued)
        : 'Manual review'
export const mainField = (f: DocumentFile) =>
  f.sheet?.totalRef ||
  f.concerns?.find((c) => f.marks[c.field]?.disagreement)?.field ||
  (f.history ? 'issued' : 'value')

export function Modal({
  title,
  subtitle,
  children,
  wide = '',
  exit,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  wide?: string
  exit?: () => void
}) {
  const { open, busy, error, fail } = useWorkspace()
  const ref = useRef<HTMLDialogElement>(null)
  const cancel = () => {
    if (!busy) {
      if (exit) exit()
      else open(null)
    }
  }
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    const parent = d.querySelector<HTMLElement>('.modal-head h2')
    parent?.focus({ preventScroll: true })
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'modal ' + wide}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !(e.target as HTMLDialogElement).matches(':hover')) cancel()
      }}
    >
      <div className="modal-layout">
        <div className="modal-head">
          <div>
            <h2 tabIndex={-1}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button aria-label="Close" type="button" onClick={cancel} className="icon-btn" disabled={busy}>
            <X />
          </button>
        </div>
        {!exit && error && (
          <div className="inline-error" role="alert">
            <TriangleAlert />
            {error}
            <button className="icon-btn" type="button" onClick={() => fail('')} aria-label="Dismiss">
              <X />
            </button>
          </div>
        )}
        {children}
      </div>
    </dialog>
  )
}
export function Footer({ children, cancel = 'Cancel' }: { children: ReactNode; cancel?: string }) {
  const { busy, open } = useWorkspace()
  return (
    <div className="modal-foot">
      {busy && <LoaderCircle className="spin" />}
      <button type="button" onClick={() => open(null)} className="btn plain" disabled={busy}>
        {cancel}
      </button>
      {children}
    </div>
  )
}
export function Hint({ children, tone = 'blue' }: { children: ReactNode; tone?: string }) {
  return (
    <div className={'hint ' + tone}>
      {tone === 'amber' ? <TriangleAlert /> : tone === 'green' ? <Check /> : <CopyCheck />}
      <div>{children}</div>
    </div>
  )
}
export function Jump({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="jump" onClick={onClick}>
      {children}
      <ChevronRight />
    </button>
  )
}
