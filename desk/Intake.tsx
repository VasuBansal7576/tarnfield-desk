'use client'
import { useState, type FormEvent } from 'react'
import { ChevronRight, Download, Paperclip, UploadCloud, X } from 'lucide-react'
import { repliesFor } from '../content/catalog'
import { Mailbox } from './Mailbox'
import { bufTo64, current, usd } from '../domain/model'
import { type Scenario } from '../domain/fiction'
import { Modal, Footer, Hint, useWorkspace, type Input } from './shared'
type Mode = 'library' | 'generate' | 'upload' | 'write'
const tabs = [
  ['library', 'Examples'],
  ['generate', 'Create a case'],
  ['upload', 'Upload email'],
  ['write', 'Compose'],
] as const
function Attachment({
  files,
  onFiles,
  mail = false,
}: {
  files: File[]
  onFiles: (f: File[]) => void
  mail?: boolean
}) {
  const { fail } = useWorkspace()
  const select = (list: FileList | null) => {
    if (!list?.length) return
    const next = mail ? [...list] : [...files, ...list]
    if (
      next.length > (mail ? 1 : 8) ||
      next.reduce((sum, f) => sum + f.size, 0) > (mail ? 3000000 : 2100000)
    ) {
      fail(mail ? 'Choose one .eml file under 3 MB.' : 'Use up to eight attachments totaling 2.1 MB or less.')
      return
    }
    if (next.some((f) => !(mail ? /\.eml$/i : /\.(pdf|xlsx)$/i).test(f.name))) {
      fail(mail ? 'Choose an .eml file.' : 'Choose PDF or XLSX files.')
      return
    }
    fail('')
    onFiles(next)
  }
  return (
    <>
      <label
        className="drop-box"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          select(e.dataTransfer.files)
        }}
      >
        <UploadCloud />
        <b>{mail ? 'Select an .eml file' : 'Add PDF or XLSX attachments'}</b>
        <span>{mail ? 'Drop one complete message up to 3 MB' : 'Up to 8 files · 2.1 MB combined'}</span>
        <input
          type="file"
          aria-label={mail ? 'Email file' : 'Attachments'}
          accept={mail ? '.eml' : '.pdf,.xlsx'}
          multiple={!mail}
          onChange={(e) => {
            select(e.target.files)
            e.target.value = ''
          }}
        />
      </label>
      {files.map((f, i) => (
        <div className="upload-pill" key={f.name + i}>
          <Paperclip />
          {f.name} · {Math.max(Math.round(f.size / 1000), 1)} KB
          <button
            type="button"
            className="icon-btn"
            aria-label="Remove file"
            onClick={() => onFiles(files.filter((_, k) => i !== k))}
          >
            <X />
          </button>
        </div>
      ))}
    </>
  )
}
export function Intake({ reply = false }: { reply?: boolean }) {
  const { data, s, run, busy, fail } = useWorkspace()
  const latest = s.messages.at(-1)!
  const options = reply
    ? repliesFor(latest.sample).map((x) => ({ key: x.key, label: x.label, detail: 'Attach to ' + s.id }))
    : data.samples.map((x) => ({ key: x.key, label: x.title, detail: x.note }))
  const [mode, setMode] = useState<Mode>(options.length ? 'library' : 'write')
  const [sender, setSender] = useState(reply ? latest.sender : 'alice@cedarbrook.example')
  const [subject, setSubject] = useState(
    reply ? ('Re: ' + s.messages[0].subject.replace(/^re:\s*/i, '')).slice(0, 200) : '',
  )
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [processing, setWorking] = useState(false)
  const [scenario, update] = useState<Scenario | null>(null)
  const [parts, setParts] = useState(['application.pdf', 'locations.xlsx', 'loss-run.pdf'])
  const [search, setSearch] = useState('')
  const disabled = busy || processing
  const apply = (input: Input) =>
    run(
      { op: reply ? 'reply' : 'new', input },
      reply ? 'Reply attached. Checks rerun on the updated file.' : 'Submission received and checked.',
    )
  async function choose(tab: Mode) {
    fail('')
    setFiles([])
    if (tab === 'generate' && !scenario) {
      try {
        setWorking(true)
        const { standard } = await import('../domain/fiction')
        const app = current(s, 'application')?.application
        const sheet = current(s, 'schedule')?.sheet
        update(
          reply
            ? {
                ...standard,
                email: latest.sender,
                insured: s.analysis.insured,
                activity: app?.industry || standard.activity,
                app: app?.value || standard.app,
                dayton: sheet?.sites[0]?.amount || standard.dayton,
                akron: sheet?.sites[1]?.amount || standard.akron,
                instructions:
                  'Please use the corrected documents attached. The application and schedule replace the earlier copies.',
              }
            : standard,
        )
      } catch {
        fail('The case builder could not load. Try again.')
        return
      } finally {
        setWorking(false)
      }
    }
    setMode(tab)
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (disabled || mode === 'library') return
    setWorking(true)
    fail('')
    try {
      if (mode === 'generate' && scenario) {
        const { generate } = await import('../domain/fiction')
        const input = await generate(scenario)
        if (reply) {
          input.files = input.files.filter((f) => parts.includes(f.name))
          if (!input.files.length) throw Error('Choose an attachment to replace.')
          input.subject = subject
        }
        await apply(input)
      } else if (mode === 'write') {
        const encoded = await Promise.all(
          files.map(async (f) => ({ name: f.name, data: bufTo64(new Uint8Array(await f.arrayBuffer())) })),
        )
        await apply({ subject, body, sender, files: encoded })
      } else if (files[0]) await apply({ raw: bufTo64(new Uint8Array(await files[0].arrayBuffer())) })
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not attach the broker message.')
    } finally {
      setWorking(false)
    }
  }
  const visible = options.filter((x) => (x.label + x.detail).toLowerCase().includes(search.toLowerCase()))
  return (
    <Modal
      title={reply ? 'Add broker reply' : 'New submission'}
      subtitle={
        reply
          ? s.analysis.insured + ' · ' + latest.sender
          : 'Process synthetic broker mail in your workspace.'
      }
      wide="large intake"
    >
      <div className="mode-bar">
        {tabs
          .filter(
            ([id]) =>
              (id !== 'library' || options.length) &&
              (id !== 'generate' || !reply || s.messages[0].sender === 'alice@cedarbrook.example'),
          )
          .map(([id, label]) => (
            <button
              key={id}
              type="button"
              disabled={disabled}
              className={id === mode ? 'active' : ''}
              data-mode={id}
              onClick={() => void choose(id)}
            >
              {id === 'generate' && reply
                ? 'Correct files'
                : id === 'upload' && !reply
                  ? 'Upload emails'
                  : label}
            </button>
          ))}
      </div>
      {mode === 'upload' && !reply ? (
        <Mailbox />
      ) : (
        <form className="modal-form" onSubmit={submit}>
          <div className="modal-body scroll stack">
            {reply && !!s.verification && (
              <Hint tone="amber">
                Adding a new message withdraws the current handoff and returns the case to the assistant for
                review.
              </Hint>
            )}
            {mode === 'library' ? (
              <>
                {reply ? (
                  <Hint>
                    Choose the broker’s response. This records a new email and reruns the checks. You will
                    still need to review any new versions.
                  </Hint>
                ) : (
                  <input
                    type="search"
                    aria-label="Search sample cases"
                    className="input"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Find a company or scenario…"
                  />
                )}
                <div className="examples">
                  {visible.map((x) => (
                    <div key={x.key} className="example">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => void apply({ sample: x.key })}
                        data-sample={x.key}
                      >
                        <span>
                          <b>{x.label}</b>
                          <small>{x.detail}</small>
                        </span>
                        <ChevronRight />
                      </button>
                      <a
                        className="icon-btn"
                        href={'/samples/' + x.key + '.eml'}
                        title="Download original email"
                        aria-label={'Download ' + x.label}
                        download
                      >
                        <Download />
                      </a>
                    </div>
                  ))}
                </div>
                {!visible.length && <p>No matching example.</p>}
                <small className="dim">
                  The download icon saves a full .eml file with its original attachments.
                </small>
              </>
            ) : (
              <>
                <Hint tone="amber">
                  Use fictional data only. Files and actions are stored on the demo server. Never upload real
                  customer, policy or personal information.
                </Hint>
                {mode === 'upload' && (
                  <>
                    <Attachment files={files} onFiles={setFiles} mail />
                    <p className="muted">
                      Use plain-text email from a fictional .example address. Supported attachments include
                      the PDF and XLSX layouts in the examples. Unknown formats need manual review.
                    </p>
                    {reply && (
                      <p>
                        To match this thread, use the same sender and set In-Reply-To to{' '}
                        <code>{latest.id}</code>. Compose a reply here to set it automatically.
                      </p>
                    )}
                  </>
                )}
                {mode === 'write' && (
                  <>
                    <label className="field">
                      From
                      <input
                        className="input"
                        required
                        type="email"
                        readOnly={reply}
                        value={sender}
                        onChange={(e) => setSender(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      Subject
                      <input
                        required
                        className="input"
                        maxLength={200}
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      Broker message
                      <textarea
                        required
                        className="input"
                        rows={4}
                        maxLength={9000}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="Describe the request in the broker’s words."
                      />
                    </label>
                    <Attachment files={files} onFiles={setFiles} />
                  </>
                )}
                {mode === 'generate' && scenario && (
                  <Generator v={scenario} change={update} reply={reply} parts={parts} setParts={setParts} />
                )}
              </>
            )}
          </div>
          {mode === 'library' ? (
            <div className="modal-foot">
              <span className="dim">
                {disabled ? 'Reading email and checking documents…' : 'Synthetic cases · no external email'}
              </span>
            </div>
          ) : (
            <Footer>
              <button
                className="btn primary"
                disabled={disabled || (mode === 'upload' && !files.length)}
                type="submit"
              >
                {disabled ? 'Processing…' : reply ? 'Attach reply' : 'Run intake'}
              </button>
            </Footer>
          )}
        </form>
      )}
    </Modal>
  )
}
function Generator({
  v,
  change,
  reply,
  parts,
  setParts,
}: {
  v: Scenario
  change: (v: Scenario) => void
  reply: boolean
  parts: string[]
  setParts: (v: string[]) => void
}) {
  const money = (field: 'app' | 'dayton' | 'akron', label: string) => (
    <label className="field">
      {label}
      <input
        type="number"
        required
        min="1"
        max="999999999"
        step="1"
        data-field={field}
        className="input"
        value={v[field] || ''}
        onChange={(e) => change({ ...v, [field]: Number(e.target.value) })}
      />
    </label>
  )
  return (
    <>
      <p className="muted">
        Build real source documents. Change either figure to create a discrepancy, or try a value just over an
        authority limit.
      </p>
      <div className="form-grid">
        <label className="field">
          Fictional insured
          <input
            className="input"
            maxLength={55}
            required
            value={v.insured}
            onChange={(e) => change({ ...v, insured: e.target.value })}
          />
        </label>
        <label className="field">
          Industry
          <select
            className="input"
            value={v.activity}
            onChange={(e) => change({ ...v, activity: e.target.value })}
          >
            {['Wholesale trade', 'Retail trade', 'Manufacturing', 'Food processing'].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        {money('app', 'Application value (USD)')}
        <div className="calculated">
          <small>Location total</small>
          <strong>{usd(v.dayton + v.akron)}</strong>
        </div>
        {money('dayton', 'Site A · Dayton, OH')}
        {money('akron', 'Site B · insured value')}
        <label className="field">
          Site B state
          <select className="input" value={v.state} onChange={(e) => change({ ...v, state: e.target.value })}>
            {['OH', 'IN', 'PA', 'IL'].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Construction
          <select
            className="input"
            value={v.building}
            onChange={(e) => change({ ...v, building: e.target.value })}
          >
            {['Steel', 'Masonry', 'Timber', ''].map((a) => (
              <option value={a} key={a}>
                {a || 'Missing'}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="checkbox">
        <input type="checkbox" checked={v.loss} onChange={(e) => change({ ...v, loss: e.target.checked })} />
        Include a fictional claims report
      </label>
      {v.loss && (
        <div className="form-grid">
          <label className="field">
            History (years)
            <input
              required
              className="input"
              type="number"
              min="1"
              max="10"
              value={v.years}
              onChange={(e) => change({ ...v, years: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            Report age (days)
            <input
              required
              className="input"
              type="number"
              min="0"
              max="365"
              value={v.age}
              onChange={(e) => change({ ...v, age: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
      <label className="field">
        Broker instructions
        <textarea
          required
          className="input"
          rows={3}
          value={v.instructions}
          onChange={(e) => change({ ...v, instructions: e.target.value })}
        />
      </label>
      {reply && (
        <div className="stack tight">
          <b>Revised attachments</b>
          {['application.pdf', 'locations.xlsx', ...(v.loss ? ['loss-run.pdf'] : [])].map((name) => (
            <label className="checkbox" key={name}>
              <input
                type="checkbox"
                checked={parts.includes(name)}
                onChange={(e) =>
                  setParts(e.target.checked ? [...parts, name] : parts.filter((p) => p !== name))
                }
              />
              {name}
            </label>
          ))}
        </div>
      )}
    </>
  )
}
