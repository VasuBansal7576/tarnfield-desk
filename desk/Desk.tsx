'use client'
import { runtime } from './runtime'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import {
  Archive,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ArrowRight,
  Info,
  CircleAlert,
  Ellipsis,
  History,
  Inbox,
  LoaderCircle,
  Menu,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import {
  type Desk as Data,
  bufTo64,
  type Source,
  type Submission,
  status,
  PEOPLE,
  current,
  activeFiles,
  type Role,
} from '../domain/model'
import {
  type Popup,
  type Tab,
  type Area,
  type RequestBody,
  type Workspace,
  SessionContext,
  Brand,
  useWorkspace,
  Avatar,
  Mark,
  fmtDate,
  fmtTime,
  Badge,
  NextButton,
  groupName,
} from './shared'
import { ordered, nextVisible, type Priority } from '../domain/priority'
import { settled, externalMessages, pendingNotice } from '../domain/delivery'
import type { MailPlan } from '../domain/inbox'
import Overview from './Overview'
import AgentReview, { useReader, EvidenceProvider } from './AgentReview'
import { useActiveReview } from './Effort'
import { Activity, HistoryTab } from './Audit'
import { PolicySystem } from './PolicySystem'
import { Evidence, FileTab, MailTab } from './Evidence'
import { Panels } from './Panels'

const navigation = [
  { route: 'inbox', label: 'Submissions', icon: Inbox },
  { route: 'records', label: 'Policy records', icon: Archive },
  { route: 'activity', label: 'Activity', icon: History },
] as const
function Navbar() {
  const { area, data, open, go } = useWorkspace()
  const [mobile, setMobile] = useState(false)
  const person = PEOPLE[data.role]
  return (
    <header className="top">
      <button
        className="mobile-nav icon-btn"
        onClick={() => setMobile(!mobile)}
        aria-label="Navigation"
        aria-expanded={mobile}
      >
        {mobile ? <X /> : <Menu />}
      </button>
      <button onClick={() => go('inbox')} aria-label="Tarnfield inbox" className="brand-button">
        <Brand />
      </button>
      <nav aria-label="Workspace" className={mobile ? 'expanded' : ''}>
        {navigation.map(({ route, label, icon: Icon }) => (
          <button
            className={route === area ? 'chosen' : ''}
            key={route}
            data-area={route}
            onClick={() => {
              setMobile(false)
              go(route)
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      <div className="top-actions">
        <button
          className="demo"
          onClick={() => {
            setMobile(false)
            open('guide')
          }}
          aria-label="Demo guide"
        >
          <BookOpen />
          <span>Demo guide</span>
        </button>
        <button
          className="person"
          aria-label={'Switch role, currently ' + person.title}
          onClick={() => {
            setMobile(false)
            open('role')
          }}
          data-testid="role"
        >
          <Avatar role={data.role} />
          <span className="who">
            <strong>{person.name}</strong>
            <small>{person.title}</small>
          </span>
          <ChevronDown />
        </button>
      </div>
    </header>
  )
}
const filters = [
  'All submissions',
  'Waiting on broker',
  'Assigned to me',
  'Actionable',
  'Follow-up due',
  'Answer due',
  'My files · within guide',
  'Overdue answers',
  'Value issues',
  'Paused',
  'Needs attention',
  'Ready to verify',
  'Awaiting broker',
  'With underwriting',
  'Closed',
] as const
type Filter = (typeof filters)[number]
function match(s: Submission, filter: Filter, role: Data['role'], p: Priority) {
  switch (filter) {
    case 'All submissions':
      return true
    case 'Actionable':
      return p.group === 'Your next actions'
    case 'Waiting on broker':
      return p.group === 'Waiting'
    case 'Answer due':
      return p.firstDue
    case 'My files · within guide':
      return p.fitReady && p.group === 'Your next actions'
    case 'Overdue answers':
      return p.firstDue && p.dueLabel === 'Overdue'
    case 'Value issues':
      return p.valueIssue
    case 'Paused':
      return p.paused
    case 'Follow-up due':
      return p.due
    case 'Assigned to me':
      return s.owner === role && !settled(s)
    case 'Needs attention':
      return s.stage === 'review' && (s.analysis.problems.length > 0 || s.analysis.exceptions.length > 0)
    case 'Ready to verify':
      return s.stage === 'review' && !s.analysis.problems.length
    case 'Awaiting broker':
      return s.stage === 'waiting' || (p.group === 'Waiting' && !p.paused) || p.due
    case 'With underwriting':
      return ['underwriting', 'referred', 'manual'].includes(s.stage)
    case 'Closed':
      return settled(s)
  }
}
function QueueView() {
  const { data, s, open, choose, mobileList, now } = useWorkspace()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('All submissions')
  const [order, setOrder] = useState<'priority' | 'recent' | 'oldest' | 'effective'>('priority')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const ranked = useMemo(() => ordered(data.items, data.role, now), [data.items, data.role, now])
  const items = ranked.filter(
    ({ s: c, priority: p }) =>
      match(c, filter, data.role, p) &&
      [
        c.analysis.insured,
        c.id,
        c.messages[0].from,
        c.messages[0].sender,
        groupName(c),
        status(c).label,
        c.messages[0].subject,
        p.reason,
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  if (order === 'recent') items.sort((a, b) => b.s.updated - a.s.updated)
  if (order === 'oldest') items.sort((a, b) => a.s.received - b.s.received)
  if (order === 'effective') items.sort((a, b) => a.priority.effective - b.priority.effective)
  const next = nextVisible(items, s.id)
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.repeat) return
      if (
        e.key.toLowerCase() === 'n' &&
        !document.querySelector('dialog[open]') &&
        !['SELECT', 'TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName || '')
      ) {
        if (next) {
          e.preventDefault()
          choose(next.id)
        }
      }
      if (
        e.key === '/' &&
        !document.querySelector('dialog[open]') &&
        !['SELECT', 'TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName || '')
      ) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', focus)
    return () => window.removeEventListener('keydown', focus)
  }, [choose, next])
  useEffect(() => {
    list.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  }, [s.id, s.updated, mobileList])
  return (
    <>
      <aside className="sidebar" aria-label="Inbox">
        <div className="sidehead">
          <div className="row between">
            <h1>
              Inbox{' '}
              <span className="counter">
                {items.length}
                {items.length !== data.items.length && ' / ' + data.items.length}
              </span>
            </h1>
            <button
              data-testid="new"
              className="btn primary compact"
              onClick={() => open(data.role === 'assistant' ? 'new' : 'role')}
              title={
                data.role === 'assistant' ? 'Add submission' : 'Switch to the assistant to add a submission'
              }
            >
              <Plus />
              New
            </button>
          </div>
          <div className="quick-filters" aria-label="Inbox views">
            {(
              [
                'All submissions',
                'Actionable',
                ...(['underwriter', 'senior', 'chief'].includes(data.role)
                  ? (['My files · within guide'] as const)
                  : (['Waiting on broker'] as const)),
              ] as const
            ).map((key, i) => (
              <button
                key={key}
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key)
                  setSearch('')
                  list.current?.scrollTo(0, 0)
                }}
              >
                {['All', 'My work', key === 'My files · within guide' ? 'In guide' : 'Waiting'][i]}
                <span>{ranked.filter(({ s: c, priority: p }) => match(c, key, data.role, p)).length}</span>
              </button>
            ))}
          </div>
          <div className="search">
            <Search />
            <input
              type="search"
              value={search}
              ref={input}
              aria-label="Search submissions"
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search submissions…"
            />
            {!search && <kbd>/</kbd>}
          </div>
          <div className="row between filterline">
            <label className="select-bare">
              <SlidersHorizontal />
              {filter}
              <ChevronDown />
              <select
                aria-label="Filter cases"
                value={filter}
                onChange={(e) => setFilter(e.target.value as Filter)}
              >
                {filters.map((f) => (
                  <option key={f} value={f}>
                    {f} ({ranked.filter(({ s: c, priority: p }) => match(c, f, data.role, p)).length})
                  </option>
                ))}
              </select>
            </label>
            <label className="select-bare muted">
              <ArrowUpDown />
              {order === 'priority'
                ? 'Priority'
                : order === 'recent'
                  ? 'Recent'
                  : order === 'effective'
                    ? 'Effective'
                    : 'Oldest'}
              <select
                aria-label="Sort cases"
                value={order}
                onChange={(e) => setOrder(e.target.value as typeof order)}
              >
                <option value="priority">Priority for my role</option>
                <option value="recent">Recent activity</option>
                <option value="oldest">Oldest received</option>
                <option value="effective">Effective date</option>
              </select>
            </label>
          </div>
        </div>
        <div className="queue scroll" ref={list}>
          {items.map(({ s: c, priority: p }, index) => {
            const today = fmtDate(c.updated) === fmtDate(now)
            const groupStart = order === 'priority' && items[index - 1]?.priority.group !== p.group
            return (
              <div key={c.id}>
                {groupStart && (
                  <div className="queue-group">
                    <span>
                      {p.group} · {items.filter((t) => t.priority.group === p.group).length}
                    </span>
                    {index === 0 && (
                      <button
                        aria-label="How priority works"
                        title="How priority works"
                        onClick={() => open('priority')}
                      >
                        <Info />
                      </button>
                    )}
                  </div>
                )}
                <button
                  className={'case-row' + (s.id === c.id ? ' selected' : '')}
                  title={p.detail}
                  onClick={() => choose(c.id)}
                  aria-current={s.id === c.id ? 'page' : undefined}
                  data-case={c.id}
                >
                  <Mark s={c} />
                  <span className="row-copy">
                    <span className="row-top">
                      <strong>{c.analysis.insured}</strong>
                      <time className={p.firstDue ? 'first-due' : ''} title={p.detail}>
                        {order === 'priority' && p.group !== 'Closed'
                          ? p.dueLabel || p.age
                          : today
                            ? fmtTime(c.updated).replace(' AM', 'a').replace(' PM', 'p')
                            : fmtDate(c.updated, false)}
                      </time>
                    </span>
                    <span className="broker-line">{groupName(c)}</span>
                    {order === 'priority' ? (
                      <span
                        className={
                          'queue-reason ' +
                          (p.due
                            ? 'due'
                            : p.paused
                              ? 'paused'
                              : p.group === 'Waiting'
                                ? 'waiting'
                                : p.group === 'Closed' ||
                                    (!c.analysis.problems.length && c.stage === 'review')
                                  ? 'ready'
                                  : p.group === 'With a colleague' || c.verification
                                    ? 'writer'
                                    : 'check')
                        }
                      >
                        {p.reason}
                      </span>
                    ) : (
                      <Badge s={c} />
                    )}
                  </span>
                </button>
              </div>
            )
          })}
          {!items.length && (
            <div className="empty">
              <Search />
              <h3>No matching cases</h3>
              <button
                className="link"
                onClick={() => {
                  setFilter('All submissions')
                  setSearch('')
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </aside>
      <CaseView next={next} />
    </>
  )
}
function CaseView({ next }: { next?: Submission }) {
  const { s, tab, page, go, open, data, choose } = useWorkspace()
  const review = useReader()
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [s.id, s.rev, tab, data.role])
  const app = current(s, 'application')?.application ?? activeFiles(s).find((f) => f.application)?.application
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'agent', label: 'AI review' },
    { id: 'files', label: 'Documents', count: s.files.length },
    { id: 'mail', label: 'Messages', count: s.messages.length + externalMessages(s).length },
    { id: 'history', label: 'Audit trail' },
  ]
  const term = app?.term
  return (
    <main className="workspace" aria-label="Submission" data-rev={s.rev}>
      <div className="case-head" data-outreach={pendingNotice(s) ? 'due' : undefined}>
        <button className="mobile-back link" onClick={() => go('inbox')}>
          <ChevronLeft />
          Inbox
        </button>
        <div className="title-line">
          <div className="case-titles">
            <div className="case-main">
              <h1>{s.analysis.insured}</h1>
              <Badge s={s} />
            </div>
            <div className="case-meta">
              <span>{s.id}</span>
              <i />
              <span>
                {app?.lines.map((x) => (x === 'GL' ? 'General liability' : x)).join(' & ') ||
                  'Coverage pending'}
              </span>
              {term && (
                <>
                  <i />
                  <span>Effective {fmtDate(term)}</span>
                </>
              )}
            </div>
          </div>
          <div className="case-actions">
            <NextButton />
            <button
              className="btn square"
              aria-label="More case actions"
              data-testid="more"
              onClick={() => open('more')}
            >
              <Ellipsis />
            </button>
          </div>
        </div>
        <div className="tabs" aria-label="Case sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              data-tab={t.id}
              className={tab === t.id ? 'active' : ''}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => page(t.id)}
            >
              {t.label}
              {t.count != null && <span className="counter">{t.count}</span>}
            </button>
          ))}
          {next && (
            <button
              type="button"
              className="next-file"
              title={'Next case · ' + next.analysis.insured + ' (N)'}
              aria-keyshortcuts="n"
              onClick={() => choose(next.id)}
            >
              Next case <ArrowRight />
            </button>
          )}
        </div>
      </div>
      <div className="work-scroll scroll" ref={scroll}>
        <div className="canvas">
          {tab === 'overview' ? (
            <Overview review={review} />
          ) : tab === 'agent' ? (
            <AgentReview key={s.id + '-' + s.rev} review={review} />
          ) : tab === 'files' ? (
            <FileTab />
          ) : tab === 'mail' ? (
            <MailTab />
          ) : (
            <HistoryTab />
          )}
        </div>
      </div>
    </main>
  )
}
function activeSeat(): Role | null {
  if (typeof window === 'undefined') return null
  const role = new URLSearchParams(window.location.search).get('seat')
  return role && Object.hasOwn(PEOPLE, role) ? (role as Role) : null
}
function announce(run: string) {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel('tarnfield-v5')
  channel.postMessage({ run })
  channel.close()
}
async function api(req?: object) {
  const seat = activeSeat()
  const r = await runtime.request(
    seat ? '/api/desk?seat=' + seat : '/api/desk',
    req
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tarnfield': 'desk' },
          body: JSON.stringify(req),
        }
      : { cache: 'no-store' },
  )
  const value = (await r.json().catch(() => null)) as
    (Data & { selected?: string; error?: string; mailbox?: MailPlan }) | null
  if (!r.ok || !value?.items?.length)
    throw Error(value?.error || 'The desk is unavailable. Refresh to check your last action.')
  return value
}
function Startup({ error, reload }: { error: string; reload: () => void }) {
  return (
    <div className="startup">
      <div className="top">
        <Brand />
      </div>
      <div className="startup-body">
        {error ? (
          <>
            <CircleAlert />
            <h2>Couldn’t load the desk</h2>
            <p>{error}</p>
            <button className="btn" onClick={reload}>
              <RefreshCw />
              Try again
            </button>
          </>
        ) : (
          <>
            <LoaderCircle className="spin" />
            <strong>Opening your inbox…</strong>
          </>
        )}
      </div>
    </div>
  )
}
export default function Desk() {
  const [data, setData] = useState<Data | null>(null)
  const [caseId, setId] = useState('')
  const [area, setArea] = useState<Area>(() =>
    typeof window !== 'undefined' &&
    ['activity', 'example'].includes(new URLSearchParams(location.search).get('view') ?? '')
      ? 'activity'
      : 'inbox',
  )
  const [tab, setTab] = useState<Tab>('overview')
  const [panel, setPanel] = useState<Popup>(null)
  const [view, inspect] = useState<Source | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [pendingUpdate, markUpdate] = useState(false)
  const [notice, tell] = useState('')
  const [mobileList, setList] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  useActiveReview(data, caseId, area, panel, busy, mobileList)
  const lock = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  function toast(text: string) {
    tell(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => tell(''), 4100)
  }
  const loadDesk = useCallback(() => {
    if (lock.current) return
    lock.current = true
    api()
      .then((d) => {
        markUpdate(false)
        setData(d)
        const deep = new URLSearchParams(location.search).get('case') || ''
        setId(
          (prev) =>
            [prev, deep].find((x) => d.items.some((t) => t.id === x)) ||
            ordered(d.items, d.role, d.serverTime ?? d.items[0].updated)[0].s.id,
        )
      })
      .catch((e: unknown) => fail(e instanceof Error ? e.message : 'Could not connect to the desk.'))
      .finally(() => {
        setBusy(false)
        lock.current = false
      })
  }, [])
  function reload() {
    if (lock.current) return
    fail('')
    setBusy(true)
    setPanel(null)
    inspect(null)
    loadDesk()
  }
  useEffect(() => {
    loadDesk()
    return () => clearTimeout(timer.current)
  }, [loadDesk])
  const runId = data?.run
  useEffect(() => {
    if (!runId || typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('tarnfield-v5')
    channel.onmessage = (e) => {
      if (e.data?.run === runId) markUpdate(true)
    }
    return () => channel.close()
  }, [runId])
  useEffect(() => {
    if (pendingUpdate && !panel && !view && !busy && !document.querySelector('[data-unsaved="true"]'))
      loadDesk()
  }, [pendingUpdate, panel, view, busy, loadDesk])
  if (!data) return <Startup error={error} reload={reload} />
  const s = data.items.find((t) => t.id === caseId) ?? data.items[0]
  function open(p: Popup) {
    if (!lock.current) {
      fail('')
      setPanel(p)
    }
  }
  function go(where: Area) {
    const url = new URL(location.href)
    if (where === 'activity') url.searchParams.set('view', 'activity')
    else url.searchParams.delete('view')
    window.history.replaceState(window.history.state, '', url.toString())
    setArea(where)
    setList(true)
  }
  function choose(id: string, target: Tab = 'overview') {
    setArea('inbox')
    setId(id)
    setTab(target)
    setList(false)
    fail('')
    const url = new URL(location.href)
    url.searchParams.delete('view')
    url.searchParams.set('case', id)
    window.history.replaceState(window.history.state, '', url.toString())
  }
  const batch: Workspace['batch'] = async (files, confirm) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    fail('')
    try {
      const raw = await Promise.all(files.map(async (f) => bufTo64(new Uint8Array(await f.arrayBuffer()))))
      const d = await api({ run: data.run, role: data.role, op: 'batch', files: raw, confirm })
      const { mailbox, ...fresh } = d
      setData(fresh)
      if (mailbox?.applied) announce(data.run)
      return mailbox
    } catch (e) {
      fail(
        (e instanceof Error ? e.message : 'Could not check the batch.') +
          (confirm ? ' Check the inbox or run a fresh preview before processing again.' : ''),
      )
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  const run: Workspace['run'] = async (what: RequestBody, success: string) => {
    if (lock.current) return false
    if (what.op === 'role' && activeSeat()) {
      const next = new URL(location.href)
      next.searchParams.set('seat', what.target)
      next.searchParams.set('case', s.id)
      window.location.assign(next.toString())
      return true
    }
    lock.current = true
    setBusy(true)
    fail('')
    try {
      const d = await api({
        run: data.run,
        role: data.role,
        ...what,
        ...(what.op === 'reply' || what.op === 'act' || what.op === 'review' ? { rev: s.rev, id: s.id } : {}),
      })
      setData(d)
      markUpdate(false)
      if (what.op !== 'role') announce(data.run)
      setPanel(null)
      inspect(null)
      if (what.op === 'new' || what.op === 'reset')
        choose(d.selected || ordered(d.items, d.role, d.serverTime ?? d.items[0].updated)[0].s.id)
      else if (what.op === 'reply' || what.op === 'act' || what.op === 'review')
        choose(s.id, what.op === 'act' && what.action.type === 'draft' ? 'mail' : 'overview')
      else if (what.op === 'role' && what.target === 'auditor') {
        setTab('history')
      } else if (what.op === 'role') setTab('overview')
      toast(success)
      return true
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not save. Refresh the file to check its latest status.')
      return false
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  return (
    <SessionContext.Provider
      value={{
        data,
        now: Math.max(tick, data.serverTime ?? s.updated),
        s,
        tab,
        area,
        panel,
        busy,
        error,
        mobileList,
        seat: activeSeat(),
        pendingUpdate,
        go,
        choose,
        open,
        page: setTab,
        inspect,
        reload,
        fail,
        batch,
        run,
      }}
    >
      <EvidenceProvider>
        <div className="app">
          <Navbar />
          {pendingUpdate && !panel && !busy && (
            <div role="status" className="new-evidence">
              <RefreshCw /> Another reviewer updated this workspace. Your open work is preserved.{' '}
              <button onClick={reload}>Reload latest</button>
            </div>
          )}
          {error && !panel && (
            <div className="inline-error" role="alert">
              <CircleAlert />
              {error}
              <button className="link" onClick={reload}>
                Refresh
              </button>
            </div>
          )}
          {area === 'inbox' ? (
            <div className={'desk ' + (mobileList ? 'showlist' : 'showfile')}>
              <QueueView key={data.run + ':' + data.role} />
            </div>
          ) : (
            <div className="full-page scroll">
              <div className="wide-wrap">
                <button className="link back" onClick={() => choose(s.id)}>
                  Back to submission
                </button>
                {area === 'activity' ? <Activity /> : <PolicySystem />}
              </div>
            </div>
          )}
        </div>
        {panel && <Panels key={panel} />}
        {view && <Evidence refTo={view} key={view.file + view.field} />}
        {notice && !panel && (
          <div className="toast" role="status">
            <Check />
            {notice}
            <button aria-label="Dismiss" onClick={() => tell('')}>
              <X />
            </button>
          </div>
        )}
      </EvidenceProvider>
    </SessionContext.Provider>
  )
}
