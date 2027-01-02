'use client'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  FileSearch2,
  FileText,
  LoaderCircle,
  Mail,
  RefreshCw,
  Search,
  Sheet,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import { type Submission, PEOPLE } from '../domain/model'
import { canKeep, pinned } from '../agent/note'
import { makePacket, type Passage } from '../agent/evidence'
import { engine, modelName } from '../agent/version'
import { type Investigation, visibleSteps, toolNames, exportTrace } from '../agent/investigate'
import { recordRun } from './usage'
import { runReview } from './agent-client'
import { SourceLink, useWorkspace } from './shared'
import { runtime } from './runtime'

type Progress = { key: string; status: string; result?: Investigation; error?: string }
export function useAgentReview(s: Submission, workspace: string) {
  const packet = useMemo(() => makePacket(s), [s])
  const [last, setLast] = useState<Progress>()
  const [request, set] = useState({ serial: 0, question: '', subject: '' })
  const subject = workspace + '-' + s.id + '-' + s.rev + '-' + s.messages.at(-1)!.hash
  const question = request.subject === subject ? request.question : ''
  const key = subject + '-' + request.serial
  useEffect(() => {
    const abort = new AbortController()
    const done = (v: Progress) => {
      if (abort.signal.aborted) return
      if (v.result || v.error) recordRun(workspace, v.result)
      setLast(v)
    }
    runReview(packet, question, abort.signal, (status) => done({ key, status })).then(
      (result) => done({ key, result, status: 'Complete' }),
      (e) =>
        done({
          key,
          status: 'Needs manual review',
          error: e instanceof Error ? e.message : 'The local model is unavailable.',
        }),
    )
    return () => abort.abort()
  }, [packet, key, question, workspace])
  const run = (q: string) => set((old) => ({ serial: old.serial + 1, subject, question: q.trim() }))
  const view: Progress = last?.key === key ? last : { key, status: 'Preparing the file…' }
  const matches = view.result ? visibleSteps(view.result.steps) : []
  const files = new Set(
    view.result?.steps
      .flatMap((t) => t.hits.map((h) => h.passage))
      .filter((p) => p.group !== 'mail')
      .map((p) => p.source.file),
  ).size
  const count = view.result?.steps.reduce((n, t) => n + t.compared, 0) || 0
  return { ...view, packet, run, matches, files, count, question, loading: !view.result && !view.error }
}
type Review = ReturnType<typeof useAgentReview>
const elapsed = (ms: number) => (ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s')
const ReaderState = createContext<Review | null>(null)
export function EvidenceProvider({ children }: { children: ReactNode }) {
  const { s, data } = useWorkspace()
  const review = useAgentReview(s, data.run)
  return <ReaderState.Provider value={review}>{children}</ReaderState.Provider>
}
export function useReader() {
  const state = useContext(ReaderState)
  if (!state) throw Error('Evidence reader context is missing.')
  return state
}
export function useHandoffSources() {
  const r = useReader()
  const { s } = useWorkspace()
  const [attached, set] = useState('')
  const candidates = s.research
    ? pinned(s)
    : [...new Map(r.matches.map((t) => [t.hits[0].passage.id, t.hits[0].passage])).values()]
  const receipt = r.result?.journal
  const evidence =
    !s.research && receipt && attached === r.key && candidates.length
      ? { journal: receipt, chosen: candidates.map((p) => p.id) }
      : undefined
  return {
    status: r.status,
    error: r.error,
    candidates,
    evidence,
    choose: (value: boolean) => set(value ? r.key : ''),
  }
}
export function HandoffSources({
  state,
  reset,
}: {
  state: ReturnType<typeof useHandoffSources>
  reset: () => void
}) {
  const { s } = useWorkspace()
  const { evidence, candidates } = state
  if (!candidates.length)
    return (
      <p className="reader-hand-msg">
        {state.error
          ? 'AI review unavailable. Check the originals manually.'
          : state.status === 'Complete'
            ? 'No AI sources selected.'
            : state.status}
      </p>
    )
  return (
    <section className="reader-handoff">
      <h3>{s.research ? 'Saved evidence' : 'AI evidence brief'}</h3>
      <p>Review these excerpts alongside the verified figures.</p>
      {candidates.map((p) => (
        <Extract p={p} key={p.id} />
      ))}
      {!s.research && (
        <label className="confirm">
          <input
            type="checkbox"
            data-testid="link-to-handoff"
            checked={!!evidence}
            onChange={(e) => {
              state.choose(e.target.checked)
              reset()
            }}
          />
          Include these {candidates.length} excerpts in the decision brief
        </label>
      )}
    </section>
  )
}
export function AgentStrip({ review: r }: { review: Review }) {
  const { s, page } = useWorkspace()
  const has = s.research
  return (
    <button
      type="button"
      className={'reader-strip' + (r.error ? ' issue' : '')}
      onClick={() => page('agent')}
      data-testid="open-agent"
    >
      {r.loading ? <LoaderCircle className="reader-spin" /> : r.error ? <TriangleAlert /> : <FileSearch2 />}
      <b>{has ? 'Evidence saved by ' + PEOPLE[has.by].name : 'AI evidence review'}</b>
      <span aria-live="polite">
        {r.result
          ? has
            ? has.chosen.length + ' sources on file'
            : r.count + ' comparisons · ' + r.files + ' attachments · ' + elapsed(r.result.journal.elapsed)
          : r.status}
      </span>
      <strong>
        {r.error ? 'Details' : r.loading ? 'See progress' : 'Review sources'}
        <ChevronRight />
      </strong>
    </button>
  )
}

function Extract({ p, check }: { p: Passage; check?: { selected: boolean; toggle: () => void } }) {
  const { s } = useWorkspace()
  const f = s.files.find((f) => f.id === p.source.file)
  const Icon = p.group === 'mail' ? Mail : p.group === 'schedule' ? Sheet : FileText
  return (
    <article className="reader-extract" data-passage={p.id}>
      <div className="reader-icon">
        <Icon />
      </div>
      <div>
        <div className="reader-line">
          <b>{p.title}</b>
          <SourceLink refTo={p.source}>{f ? f.name + ' · ' + p.location : p.location}</SourceLink>
        </div>
        <p>{p.text}</p>
      </div>
      {check && (
        <label title="Keep this source">
          <input
            type="checkbox"
            aria-label={'Keep ' + p.id}
            checked={check.selected}
            onChange={check.toggle}
          />
        </label>
      )}
    </article>
  )
}

function Selection({ review: r, result }: { review: Review; result: Investigation }) {
  const { s, data, busy, run } = useWorkspace()
  const keep = canKeep(s, data.role)
  const picked = [...new Map(r.matches.map((t) => [t.hits[0].passage.id, t.hits[0].passage])).values()]
  const [chosen, set] = useState(picked.map((p) => p.id))
  function save() {
    void run(
      { op: 'act', action: { type: 'keepEvidence', journal: result.journal, chosen, approve: true } },
      'Selected evidence linked to the case.',
    )
  }
  return (
    <div className="reader-list card" data-testid="agent-results">
      <div className="reader-heading">
        <div>
          <h2>{r.question ? 'Closest passages' : 'Draft evidence brief'}</h2>
          <p>
            {r.question ? '“' + r.question + '”' : 'Open a citation to check the email, PDF or worksheet.'}
          </p>
        </div>
        <span>
          {elapsed(result.journal.elapsed)} · {r.count} comparisons
        </span>
      </div>
      {!picked.length ? (
        <div className="reader-none">
          <Search />
          <div>
            <b>No strong match in the indexed evidence</b>
            <p>Try a specific address, claim or coverage term. Check any unindexed documents manually.</p>
          </div>
        </div>
      ) : (
        picked.map((p) => (
          <Extract
            p={p}
            key={p.id}
            check={
              keep
                ? {
                    selected: chosen.includes(p.id),
                    toggle: () =>
                      set((ids) => (ids.includes(p.id) ? ids.filter((x) => x !== p.id) : [...ids, p.id])),
                  }
                : undefined
            }
          />
        ))
      )}
      {!!picked.length && (
        <footer className="reader-keep">
          <p>
            {keep
              ? s.research
                ? 'Replacing the saved excerpts keeps the old set in the audit trail.'
                : 'Save checked excerpts for the next reviewer. All verification steps still apply.'
              : 'These are supporting excerpts. The file’s owner and review status control saving.'}
          </p>
          {keep && (
            <button
              className="btn primary compact"
              data-testid="save-agent"
              disabled={!chosen.length || busy}
              onClick={save}
            >
              <Check />
              {s.research ? 'Replace' : 'Save'} {chosen.length} {chosen.length === 1 ? 'source' : 'sources'}
            </button>
          )}
        </footer>
      )}
    </div>
  )
}
function Trace({ review: r, result }: { review: Review; result: Investigation }) {
  const download = () => {
    const data = exportTrace(r.packet, result)
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = r.packet.id + '-r' + r.packet.revision + '-model.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
  return (
    <details className="reader-trace card" data-testid="agent-trace">
      <summary>
        How the agent worked <span>{result.steps.length} steps · MiniLM</span>
      </summary>
      <div>
        <p>
          <b>{modelName}</b> · {engine} · revision {r.packet.revision}
        </p>
        <p>
          The browser ranks passages and uses selected text to look for related sources. Higher scores mean a
          closer match. They do not measure accuracy. Search results can miss evidence.
        </p>
        <ol>
          {result.steps.map((step, i) => (
            <li key={i}>
              <b>{toolNames[step.tool]}</b> · {step.compared} {step.compared === 1 ? 'passage' : 'passages'}
              {step.related ? ' · followed ' + step.related : ''}
              <p>{step.question}</p>
              <div className="reader-ranks">
                {step.hits.map(({ passage: p, score }) => (
                  <SourceLink key={p.id} refTo={p.source}>
                    {p.id} · {score.toFixed(2)}
                  </SourceLink>
                ))}
              </div>
            </li>
          ))}
        </ol>
        <p>
          {r.packet.passages.length} passages indexed · {r.packet.omitted} omitted by the passage limit. Model
          input consists of email text, recognized fields, selected PDF notes and schedule cells. Scans need
          confirmation first.
        </p>
        <p className="reader-code">Model SHA-256 · {result.journal.weights}</p>
        <button className="link" onClick={download}>
          <Download />
          Download this run
        </button>
        {!runtime.offline && (
          <a className="link" href="/ai/notices.txt" target="_blank" rel="noreferrer">
            Model notices
          </a>
        )}
      </div>
    </details>
  )
}
export default function AgentReview({ review: r }: { review: Review }) {
  const { s, page } = useWorkspace()
  const [input, set] = useState(r.question)
  const a = s.analysis
  const issue = a.problems[0] || a.exceptions[0]
  const skipped = r.packet.documents.filter((f) => f.count === 0)
  const sample =
    r.packet.passages.find(
      (p) =>
        p.group === 'schedule' &&
        p.title === 'Location value' &&
        a.problems.some((x) => x.detail.includes(p.text.split(',')[0])),
    ) ?? r.packet.passages.find((p) => p.title === 'Location value')
  const suggestions = [
    sample ? 'What is the amount for ' + sample.text.split(',')[0] + '?' : 'When does coverage start?',
    r.packet.passages.some((p) => p.source.field === 'description')
      ? 'What happened in the prior claim?'
      : 'Which site is built in steel?',
  ]
  const search = (q: string) => {
    set(q)
    r.run(q)
  }
  return (
    <div className="reader-review" data-reader={r.error ? 'error' : r.loading ? 'running' : 'ready'}>
      <header className="reader-heading">
        <div>
          <h2>AI evidence review</h2>
          <p>MiniLM runs on this device. Only original evidence can be saved.</p>
        </div>
        <button
          className="btn compact"
          data-testid="rerun-agent"
          disabled={r.loading}
          onClick={() => search('')}
        >
          <RefreshCw />
          {r.question ? 'Back to brief' : r.error ? 'Retry' : 'Run again'}
        </button>
      </header>
      <div className="reader-search">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (input.trim() && !r.loading) r.run(input)
          }}
        >
          <Search />
          <input
            maxLength={220}
            aria-label="Ask this file"
            placeholder="Ask about a location, limit or claim…"
            value={input}
            onChange={(e) => set(e.target.value)}
          />
          <button
            className="btn primary compact"
            data-testid="ask-agent"
            disabled={r.loading || !input.trim()}
          >
            Search <ArrowRight />
          </button>
        </form>
        <div>
          {suggestions.map((q) => (
            <button type="button" key={q} disabled={r.loading} onClick={() => search(q)}>
              {q}
            </button>
          ))}
        </div>
      </div>
      <div className="reader-panels">
        <div className="reader-stack">
          {r.result ? (
            <Selection key={r.key} review={r} result={r.result} />
          ) : (
            <div className="reader-none card" role="status">
              {r.error ? <TriangleAlert /> : <LoaderCircle className="reader-spin" />}
              <div>
                <b>{r.status}</b>
                <p>{r.error || 'You can keep reviewing while this runs.'}</p>
                {r.error && (
                  <button className="link" onClick={() => page('files')}>
                    Check documents manually
                  </button>
                )}
              </div>
            </div>
          )}
          {r.result && <Trace review={r} result={r.result} />}
        </div>
        <aside className="reader-stack">
          <div className={'reader-guard card' + (issue ? ' warning' : '')}>
            <h3>{issue ? <TriangleAlert /> : <ShieldCheck />}Rule checks</h3>
            <h2>{issue?.title || 'Review required'}</h2>
            <p>{issue?.detail || a.recommendation}</p>
            {!!issue?.refs.length && (
              <div className="reader-ranks">
                {issue.refs.slice(0, 3).map((ref, i) => (
                  <SourceLink refTo={ref} key={i} />
                ))}
              </div>
            )}
            <button className="link" onClick={() => page('overview')}>
              {a.problems.length > 1 ? 'Review all ' + a.problems.length + ' issues' : 'Open case overview'}
              <ArrowRight />
            </button>
          </div>
          {s.research && (
            <section className="reader-saved card">
              <h3>Saved by {PEOPLE[s.research.by].name}</h3>
              <p>
                Revision {s.research.journal.revision} · {s.research.journal.question || 'Automatic review'}
              </p>
              {pinned(s).map((p) => (
                <Extract p={p} key={p.id} />
              ))}
            </section>
          )}
          <section className="reader-scope card">
            <h3>Coverage of this file</h3>
            <p>
              {r.packet.passages.filter((p) => p.group === 'mail').length} email passages ·{' '}
              {r.packet.documents.length} active attachments
            </p>
            {r.packet.documents.map((d) => (
              <div key={d.id}>
                <span>{d.name}</span>
                <b>{d.count || 'Manual'}</b>
              </div>
            ))}
            {(skipped.length > 0 || r.packet.omitted > 0) && (
              <p className="reader-risk">Some material was excluded. Inspect the originals before acting.</p>
            )}
            <button className="link" onClick={() => page('files')}>
              View originals <ArrowRight />
            </button>
          </section>
        </aside>
      </div>
    </div>
  )
}
