'use client'
import { useState, useEffect, useRef, useCallback } from 'react'
import {
  Archive,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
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
  type Source,
  type Submission,
  status,
  PEOPLE,
  current,
  activeFiles,
  REVIEW_DATE,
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
  isClosed,
  groupName,
} from './shared'
import Overview from './Overview'
import { Activity, HistoryTab, PolicySystem } from './Audit'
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
  'Assigned to me',
  'Needs attention',
  'Ready to verify',
  'Awaiting broker',
  'With underwriting',
  'Closed',
] as const
type Filter = (typeof filters)[number]
function match(s: Submission, filter: Filter, role: Data['role']) {
  switch (filter) {
    case 'All submissions':
      return true
    case 'Assigned to me':
      return s.owner === role && !isClosed(s)
    case 'Needs attention':
      return s.stage === 'review' && (s.analysis.problems.length > 0 || s.analysis.exceptions.length > 0)
    case 'Ready to verify':
      return s.stage === 'review' && !s.analysis.problems.length
    case 'Awaiting broker':
      return s.stage === 'waiting'
    case 'With underwriting':
      return ['underwriting', 'referred', 'manual'].includes(s.stage)
    case 'Closed':
      return isClosed(s)
  }
}
function Sidebar() {
  const { data, s, open, choose, mobileList } = useWorkspace()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('All submissions')
  const [order, setOrder] = useState<'recent' | 'oldest' | 'effective'>('recent')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const items = data.items.filter(
    (c) =>
      match(c, filter, data.role) &&
      [
        c.analysis.insured,
        c.id,
        c.messages[0].from,
        c.messages[0].sender,
        groupName(c),
        status(c).label,
        c.messages[0].subject,
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  if (order === 'oldest') items.sort((a, b) => a.received - b.received)
  if (order === 'effective')
    items.sort(
      (a, b) =>
        (Date.parse(current(a, 'application')?.application?.term || '') || Infinity) -
        (Date.parse(current(b, 'application')?.application?.term || '') || Infinity),
    )
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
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
  }, [])
  useEffect(() => {
    list.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  }, [s.id, s.updated, mobileList])
  return (
    <aside className="sidebar" aria-label="Inbox">
      <div className="sidehead">
        <div className="row between">
          <h1>
            Inbox <span className="counter">{data.items.length}</span>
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
                  {f} ({data.items.filter((c) => match(c, f, data.role)).length})
                </option>
              ))}
            </select>
          </label>
          <label className="select-bare muted">
            <ArrowUpDown />
            {order === 'recent' ? 'Recent' : order === 'effective' ? 'Effective' : 'Oldest'}
            <select
              aria-label="Sort cases"
              value={order}
              onChange={(e) => setOrder(e.target.value as typeof order)}
            >
              <option value="recent">Recent activity</option>
              <option value="oldest">Oldest received</option>
              <option value="effective">Effective date</option>
            </select>
          </label>
        </div>
      </div>
      <div className="queue scroll" ref={list}>
        {items.map((c) => {
          const today = fmtDate(c.updated) === fmtDate(REVIEW_DATE)
          return (
            <button
              className={'case-row' + (s.id === c.id ? ' selected' : '')}
              key={c.id}
              onClick={() => choose(c.id)}
              aria-current={s.id === c.id ? 'page' : undefined}
              data-case={c.id}
            >
              <Mark s={c} />
              <span className="row-copy">
                <span className="row-top">
                  <strong>{c.analysis.insured}</strong>
                  <time>
                    {today
                      ? fmtTime(c.updated).replace(' AM', 'a').replace(' PM', 'p')
                      : fmtDate(c.updated, false)}
                  </time>
                </span>
                <span className="broker-line">{groupName(c)}</span>
                <Badge s={c} />
              </span>
            </button>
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
  )
}
function CaseView() {
  const { s, tab, page, go, open, data } = useWorkspace()
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [s.id, s.rev, tab, data.role])
  const app = current(s, 'application')?.application ?? activeFiles(s).find((f) => f.application)?.application
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'files', label: 'Documents', count: s.files.length },
    { id: 'mail', label: 'Messages', count: s.messages.length + s.sent.length },
    { id: 'history', label: 'Audit trail' },
  ]
  const term = app?.term
  return (
    <main className="workspace" aria-label="Submission">
      <div className="case-head">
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
        </div>
      </div>
      <div className="work-scroll scroll" ref={scroll}>
        <div className="canvas">
          {tab === 'overview' ? (
            <Overview />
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
async function api(req?: object) {
  const r = await fetch(
    '/api/desk',
    req
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tarnfield': 'desk' },
          body: JSON.stringify(req),
        }
      : { cache: 'no-store' },
  )
  const value = (await r.json().catch(() => null)) as (Data & { selected?: string; error?: string }) | null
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
  const [area, setArea] = useState<Area>('inbox')
  const [tab, setTab] = useState<Tab>('overview')
  const [panel, setPanel] = useState<Popup>(null)
  const [view, inspect] = useState<Source | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [notice, tell] = useState('')
  const [mobileList, setList] = useState(false)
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
        setData(d)
        const deep = new URLSearchParams(location.search).get('case') || ''
        setId((prev) => [prev, deep].find((x) => d.items.some((t) => t.id === x)) || d.items[0].id)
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
  if (!data) return <Startup error={error} reload={reload} />
  const s = data.items.find((t) => t.id === caseId) ?? data.items[0]
  function open(p: Popup) {
    if (!lock.current) {
      fail('')
      setPanel(p)
    }
  }
  function go(where: Area) {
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
    url.searchParams.set('case', id)
    window.history.replaceState(window.history.state, '', url.toString())
  }
  const run: Workspace['run'] = async (what: RequestBody, success: string) => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    fail('')
    try {
      const d = await api({
        run: data.run,
        role: data.role,
        ...what,
        ...(what.op === 'reply' || what.op === 'act' ? { rev: s.rev, id: s.id } : {}),
      })
      setData(d)
      setPanel(null)
      inspect(null)
      if (what.op === 'new' || what.op === 'reset') choose(d.selected || d.items[0].id)
      else if (what.op === 'reply' || what.op === 'act')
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
        s,
        tab,
        area,
        panel,
        busy,
        error,
        mobileList,
        go,
        choose,
        open,
        page: setTab,
        inspect,
        reload,
        fail,
        run,
      }}
    >
      <div className="app">
        <Navbar />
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
            <Sidebar key={data.run} />
            <CaseView />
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
    </SessionContext.Provider>
  )
}
