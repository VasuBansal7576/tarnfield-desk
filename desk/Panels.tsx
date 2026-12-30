'use client'
import {
  BookOpen,
  Check,
  ChevronRight,
  Download,
  FileClock,
  FileInput,
  History,
  Inbox,
  MailPlus,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Users,
  Workflow,
} from 'lucide-react'
import { GUIDE, PEOPLE, INTENTS, type Role } from '../domain/model'
import { canClearScope, scopeImpact } from '../domain/scope'
import {
  useWorkspace,
  Avatar,
  Chip,
  Modal,
  Footer,
  Hint,
  Jump,
  SourceLink,
  isClosed,
  isHeld,
  versionOptions,
  fileURL,
  fmtDate,
  type Panel,
} from './shared'
import { Draft, Compare, Scope, Handoff, Return, DecisionPanel, Manual } from './Actions'
import { Receipt } from './Audit'
import { Intake } from './Intake'

const authority = {
  assistant: 'Review submissions, confirm the sources and request missing information.',
  underwriter: 'Approve quotes up to $10M, decline or refer to higher authority.',
  senior: 'Review referrals and approve quotes up to $50M.',
  chief: 'Review cases above $50M and referred exceptions.',
  auditor: 'Inspect evidence, decisions and exports in read-only mode.',
}
function Roles() {
  const { s, data, busy, run } = useWorkspace()
  const assigned = !isClosed(s) && s.owner
  const roles = Object.keys(PEOPLE) as Role[]
  if (assigned && assigned !== data.role)
    roles.sort((a, b) => Number(b === assigned) - Number(a === assigned))
  return (
    <Modal title="Switch demo role" subtitle="Each action records the selected identity.">
      <div className="modal-body scroll stack">
        <div className="role-list">
          {roles.map((r) => (
            <button
              key={r}
              data-role={r}
              disabled={busy || data.role === r}
              onClick={() => void run({ op: 'role', target: r }, 'Now reviewing as ' + PEOPLE[r].name + '.')}
            >
              <Avatar role={r} />
              <span>
                <b>
                  {PEOPLE[r].name}{' '}
                  {assigned === r && (
                    <Chip tone="blue" dot={false}>
                      Assigned
                    </Chip>
                  )}
                </b>
                <strong>{PEOPLE[r].title}</strong>
                <small>{authority[r]}</small>
              </span>
              {r === data.role ? <Check /> : <ChevronRight />}
            </button>
          ))}
        </div>
        <Hint>
          Roles are simulated for this demo. Each visitor gets an independent workspace. Production access
          would use authenticated staff identities.
        </Hint>
      </div>
    </Modal>
  )
}
function More() {
  const { s, open, page, reload, data } = useWorkspace()
  const assistant = data.role === 'assistant' && !isClosed(s)
  const link = (key: Panel) => () => open(key)
  return (
    <Modal title="Case actions" subtitle={s.id + ' · ' + s.analysis.insured}>
      <div className="modal-body scroll menu-list">
        {assistant && (
          <button onClick={link('reply')}>
            <Inbox />
            Add broker reply
          </button>
        )}
        {assistant && s.stage === 'review' && !isHeld(s) && (
          <button onClick={link('draft')}>
            <MailPlus />
            Write a broker request
          </button>
        )}
        {assistant && s.stage === 'review' && !isHeld(s) && !!s.analysis.problems.length && (
          <button onClick={link('manual')}>
            <FileInput />
            Request a manual check
          </button>
        )}
        {assistant && s.stage === 'review' && !!versionOptions(s).length && (
          <button onClick={link('versions')}>
            <FileClock />
            Compare versions
          </button>
        )}
        {assistant &&
          s.stage === 'review' &&
          s.analysis.problems.some((p) => p.group === 'scope') &&
          canClearScope(s) &&
          !scopeImpact(s) && (
            <button onClick={link('scope')}>
              <MessageSquareText />
              Review broker instructions
            </button>
          )}
        {data.role === s.owner && !!s.verification && !isClosed(s) && (
          <button onClick={link('return')}>
            <FileInput />
            Return to assistant
          </button>
        )}
        <button onClick={link('appetite')}>
          <BookOpen />
          Appetite & authority guide
        </button>
        <button onClick={link('analysis')}>
          <Workflow />
          View agent checks
        </button>
        <button
          onClick={() => {
            open(null)
            page('history')
          }}
        >
          <History />
          Inspect audit trail
        </button>
        <a download href={fileURL(s, { audit: 'zip' })}>
          <Download />
          Download audit pack
        </a>
        <button onClick={link('role')}>
          <Users />
          Switch demo role
        </button>
        <button onClick={reload}>
          <RefreshCw />
          Reload workspace
        </button>
      </div>
    </Modal>
  )
}
function Appetite() {
  const { s } = useWorkspace()
  return (
    <Modal
      title="Appetite & authority"
      subtitle={GUIDE.version + ' · reviewed as of ' + fmtDate(GUIDE.asOf)}
      wide="large"
    >
      <div className="modal-body scroll stack">
        <Hint tone={s.analysis.problems.length || s.analysis.exceptions.length ? 'amber' : 'green'}>
          <b>{s.analysis.insured}</b>
          <p>{s.analysis.recommendation}</p>
          {s.analysis.exceptions.map((p, i) => (
            <p key={i}>
              {p.detail} <SourceLink refTo={p.refs[0]} />
            </p>
          ))}
        </Hint>
        <h3>Confirmed quote authority</h3>
        <div className="guide-limits">
          <div>
            <b>Underwriter</b>
            <span>Up to and including $10M</span>
          </div>
          <div>
            <b>Senior underwriter</b>
            <span>Over $10M through $50M</span>
          </div>
          <div>
            <b>Chief Underwriting Officer</b>
            <span>Over $50M</span>
          </div>
        </div>
        <p>
          Use the total insured property value. Liability limits and sales are separate figures. Every
          exception requires a human referral at any value. Only people can quote, decline or refer.
        </p>
        <h3>Illustrative appetite rules</h3>
        <dl className="info-lines">
          <div>
            <dt>Industries</dt>
            <dd>{GUIDE.activity.join(', ')}</dd>
          </div>
          <div>
            <dt>Construction</dt>
            <dd>{GUIDE.construction.join(', ')}</dd>
          </div>
          <div>
            <dt>States</dt>
            <dd>Ohio, Indiana, Pennsylvania</dd>
          </div>
        </dl>
        <h3>Submission checks</h3>
        <p>
          Require five continuous years of claims history issued within the last 90 days. The demo checks
          every requested line, legal entity and date range. It also checks that the last period ends within
          90 days of the review date.
        </p>
        <p>
          Ask for a current application, the location schedule with addresses, states, construction and
          values, and the carrier’s loss history. Any conflicting value stays unconfirmed pending broker
          clarification.
        </p>
        <Hint>
          The review date stays fixed for these fictional examples. Actual activity timestamps use Eastern
          time. The demo assumes an initial underwriter review before a senior or chief takes a referral.
        </Hint>
      </div>
    </Modal>
  )
}
function Checks() {
  const { s, open, inspect } = useWorkspace()
  const m = s.messages.at(-1)!
  return (
    <Modal
      title="Agent checks"
      subtitle={s.id + ' · Revision ' + s.rev + ' · ' + s.analysis.guide}
      wide="large"
    >
      <div className="modal-body scroll stack">
        <div className="agent-list">
          {s.analysis.checks.map((c, i) => (
            <div key={c.name}>
              <span className={'check-icon ' + (c.result === 'complete' ? '' : 'warn')}>
                {c.result === 'complete' ? <Check /> : '!'}
              </span>
              <div>
                <h3>{c.name}</h3>
                <p>{c.detail}</p>
                {i === 1 && (
                  <>
                    <p>
                      <b>{INTENTS[m.reading.intent]}</b>. {m.reading.explanation}
                    </p>
                    <button
                      className="link"
                      onClick={() => inspect({ file: 'mail-' + m.number, field: m.reading.lines[0] })}
                    >
                      Review original message
                      <ChevronRight />
                    </button>
                  </>
                )}
                {i === 4 && (
                  <button className="link" onClick={() => open('appetite')}>
                    View active rules
                    <ChevronRight />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <Hint>
          The file and amount checks run in code. For an exact match to a previously tested synthetic thread,
          the language reader can reuse a recorded GPT-6.3 Astra result. New messages use local rules and
          human review. No paid model is called.
        </Hint>
      </div>
    </Modal>
  )
}
function Guide() {
  const { open, choose, data } = useWorkspace()
  const jump = (id: string) => {
    open(null)
    choose(id)
  }
  return (
    <Modal
      title="Explore the underwriting desk"
      subtitle="Fictional commercial property and liability submissions"
      wide="large"
    >
      <div className="modal-body scroll stack">
        <Hint>
          Start as Maya Chen, the underwriting assistant. Use the name in the top bar to change roles. Every
          action stays in this browser’s demo workspace.
        </Hint>
        <div className="guide-start">
          <h3>Try the $3M discrepancy</h3>
          <ol>
            <li>
              Open Maple Wharf Supply. Select the application and spreadsheet figures to see their sources.
            </li>
            <li>
              Review the draft and send it to the simulated broker. Add the $12M reply. Compare the two files
              and explain which version to keep.
            </li>
            <li>
              Verify the value, cite the broker’s line and hand off. Switch to James Wilson. A $12M quote
              requires a referral.
            </li>
            <li>
              Refer to Priya Shah. Switch to her role, make a decision and inspect the resulting policy record
              and audit trail.
            </li>
          </ol>
          <button className="btn primary" onClick={() => jump('TF-1048')}>
            Open Maple Wharf
            <ChevronRight />
          </button>
        </div>
        <h3>Explore another path</h3>
        <div className="jump-list">
          <Jump onClick={() => jump('TF-1047')}>Cedar & Finch · matched forms</Jump>
          <Jump onClick={() => jump('TF-1044')}>Meadow Line · a change in coverage</Jump>
          <Jump onClick={() => jump('TF-1043')}>Silverline · a guide exception</Jump>
          <Jump onClick={() => jump('TF-1041')}>Stave & Reed · a formula omits a site</Jump>
          <Jump onClick={() => open(data.role === 'assistant' ? 'new' : 'role')}>
            {data.role === 'assistant'
              ? 'Create a new case with your own figures'
              : 'Switch to the assistant to create a case'}
          </Jump>
        </div>
        <h3>What actually runs</h3>
        <p>
          Intake reads the original email, PDF fields and spreadsheet rows. Code recomputes insured values and
          checks the guide. The message reader uses local rules or a recorded Astra reading for a matching
          synthetic thread. The public desk makes no paid model calls.
        </p>
        <p>
          The broker inbox, identities and policy system are simulated. The starting queue includes example
          actions. No email is delivered and no policy is bound. All cases use {fmtDate(GUIDE.asOf)} for
          claims checks.
        </p>
        <div className="row wrap">
          <button className="btn" onClick={() => open('appetite')}>
            <BookOpen />
            Appetite guide
          </button>
          <button className="btn" onClick={() => open('reset')}>
            <RotateCcw />
            Reset my demo
          </button>
        </div>
      </div>
    </Modal>
  )
}
function Reset() {
  const { busy, run } = useWorkspace()
  return (
    <Modal title="Start a fresh workspace?">
      <div className="modal-body scroll">
        <p>
          Your current workspace will no longer be accessible from this browser. Download any audit packs you
          want to keep first. This resets the demo view and does not erase server records.
        </p>
      </div>
      <Footer>
        <button
          className="btn primary"
          disabled={busy}
          onClick={() => void run({ op: 'reset' }, 'Started a new demo workspace.')}
        >
          Start fresh
        </button>
      </Footer>
    </Modal>
  )
}
export function Panels() {
  const { panel } = useWorkspace()
  switch (panel) {
    case 'role':
      return <Roles />
    case 'new':
      return <Intake />
    case 'reply':
      return <Intake reply />
    case 'draft':
      return <Draft />
    case 'versions':
      return <Compare />
    case 'scope':
      return <Scope />
    case 'handoff':
      return <Handoff />
    case 'decision':
      return <DecisionPanel />
    case 'return':
      return <Return />
    case 'manual':
      return <Manual />
    case 'receipt':
      return <Receipt />
    case 'more':
      return <More />
    case 'guide':
      return <Guide />
    case 'reset':
      return <Reset />
    case 'appetite':
      return <Appetite />
    case 'analysis':
      return <Checks />
    default:
      return null
  }
}
