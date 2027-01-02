'use client'
import { runtime } from './runtime'
import { useState, useRef } from 'react'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  CornerDownRight,
  Inbox,
  LoaderCircle,
  MailPlus,
  UploadCloud,
  X,
} from 'lucide-react'
import { canImport, MAIL_BYTES, MAIL_COUNT, type MailPlan, type Arrival } from '../domain/inbox'
import { ordered } from '../domain/priority'
import { useWorkspace } from './shared'

// The single-message examples remain available alongside a genuinely mixed delivery.
const sampleDay = ['E27-2', 'N04R', 'G76-1', 'K87-2', 'N01', 'E27-1', 'N06R']
const routeName = { new: 'New case', reply: 'Reply', review: 'Check manually', duplicate: 'Duplicate' }

export function Mailbox() {
  const { batch, busy, fail, open, choose, data, now } = useWorkspace()
  const [files, setFiles] = useState<File[]>([])
  const [plan, setPlan] = useState<MailPlan>()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const disabled = busy || loading || saving
  const reset = () => {
    fail('')
    setFiles([])
    setPlan(undefined)
  }
  async function inspect(input: File[]) {
    if (busy || !input.length) return
    if (
      input.length > MAIL_COUNT ||
      input.reduce((n, f) => n + f.size, 0) > MAIL_BYTES ||
      input.some((f) => !f.size || !/\.eml$/i.test(f.name))
    ) {
      fail('Choose up to ten complete .eml files totaling 3 MB or less.')
      return
    }
    setFiles(input)
    setPlan(await batch(input))
    list.current?.scrollTo(0, 0)
  }
  async function examples() {
    if (disabled) return
    setLoading(true)
    fail('')
    try {
      const incoming = await Promise.all(
        sampleDay.map(async (name) => {
          const r = await runtime.request('/samples/' + name + '.eml', { redirect: 'error' })
          if (!r.ok) throw Error()
          return new File([await r.blob()], name + '.eml', { type: 'message/rfc822' })
        }),
      )
      await inspect(incoming)
    } catch {
      fail('Could not load the sample inbox. Choose a local .eml file instead.')
    } finally {
      setLoading(false)
    }
  }
  async function apply() {
    if (disabled || !plan || plan.applied) return
    setSaving(true)
    try {
      const receipt = await batch(files, plan.key)
      setPlan(receipt)
      list.current?.scrollTo(0, 0)
    } finally {
      setSaving(false)
    }
  }
  const rows = plan?.rows || []
  const ready = rows.filter(canImport)
  const saved = rows.filter((x) => x.saved)
  const skipped = rows.filter((x) => x.route === 'duplicate')
  const held = rows.filter((x) => x.route === 'review')
  const applied = plan?.applied
  const display = [
    ...held,
    ...ready.filter((x) => x.withdraws),
    ...ready.filter((x) => !x.withdraws),
    ...skipped,
  ]
  const download = () => {
    const receipt = {
      format: 'tarnfield.inbox-receipt.v1',
      at: new Date().toISOString(),
      rows: display.map((x) => ({
        file: files[x.slot].name,
        status: x.uncertain ? 'Check status' : x.saved ? 'Processed' : routeName[x.route],
        case: x.caseId,
        revision: x.saved && x.revision != null ? x.revision + 1 : undefined,
        detail: x.reason,
      })),
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = 'tarnfield-inbox-receipt.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const next = ordered(
    data.items.filter((s) => saved.some((x) => x.caseId === s.id)),
    data.role,
    now,
  )[0]?.s
  function jump(id: string) {
    open(null)
    choose(id)
  }
  const row = (item: Arrival) => {
    const Icon = item.saved
      ? CheckCircle2
      : { new: MailPlus, reply: CornerDownRight, duplicate: Copy, review: AlertTriangle }[item.route]
    const target = data.items.find((s) => s.id === item.caseId)
    const id = item.caseId
    return (
      <li key={item.slot} className={item.saved ? 'done' : item.route}>
        <Icon aria-hidden />
        <div className="delivery-info">
          <div className="delivery-top">
            <strong>{item.subject}</strong>
            <b>{item.saved ? 'Processed' : item.uncertain ? 'Check status' : routeName[item.route]}</b>
          </div>
          <small>
            {files[item.slot]?.name}
            {item.sender && ' · ' + item.sender}
          </small>
          <p className={item.withdraws && !applied ? 'withdraws' : ''}>
            {item.reason}
            {id && ' '}
            {target && id && applied ? (
              <button type="button" className="link" onClick={() => jump(id)}>
                Open {id}
              </button>
            ) : (
              id && <span>{id}</span>
            )}
          </p>
        </div>
        {!applied && (
          <button
            disabled={disabled}
            type="button"
            className="icon-btn"
            aria-label={'Remove ' + files[item.slot]?.name + ' from batch'}
            title="Remove and preview again"
            onClick={() =>
              files.length === 1 ? reset() : void inspect(files.filter((_, i) => i !== item.slot))
            }
          >
            <X />
          </button>
        )}
      </li>
    )
  }
  return (
    <div className="modal-form">
      <div className="modal-body scroll stack delivery" ref={list} aria-busy={disabled}>
        {!plan ? (
          <>
            <label
              className="drop-box"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                if (!disabled) void inspect(Array.from(e.dataTransfer.files))
              }}
            >
              {disabled ? <LoaderCircle className="spin" /> : <UploadCloud />}
              <b>{disabled ? 'Checking the mail…' : 'Drop or choose emails'}</b>
              <span>Up to 10 .eml files · 3 MB combined</span>
              <input
                aria-label="Email files"
                type="file"
                multiple
                accept=".eml"
                disabled={disabled}
                onChange={(e) => {
                  const input = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  void inspect(input)
                }}
              />
            </label>
            <section className="practice-batch">
              <Inbox aria-hidden />
              <div>
                <strong>Try a morning inbox</strong>
                <p>Seven emails, including a duplicate, a missing parent and an out-of-order reply.</p>
                <button type="button" className="link" disabled={disabled} onClick={() => void examples()}>
                  Preview sample batch
                </button>
              </div>
            </section>
            <p className="dim">
              Use fictional .example mail only. Preview checks the headers in your workspace. It saves no
              cases. Processing stores the original emails and attachments.
            </p>
          </>
        ) : (
          <>
            <header className="batch-summary" role="status">
              <strong>{applied ? saved.length + ' processed' : ready.length + ' ready'}</strong>
              <span>{held.length} to check</span>
              <span>
                {skipped.length} duplicate{skipped.length !== 1 ? 's' : ''}
              </span>
            </header>
            <p>
              {applied
                ? 'Only processed emails were added. Keep the originals for any manual checks.'
                : 'Review the matches before processing. Duplicates and messages marked for a manual check will stay out of the inbox.'}
            </p>
            {rows.some((x) => x.uncertain) && (
              <p className="withdraws" role="alert">
                A save could not be confirmed. Check the inbox before importing any more mail.
              </p>
            )}
            {applied && (
              <button type="button" className="link delivery-export" onClick={download}>
                Save processing receipt
              </button>
            )}
            <ul className="delivery-list">{display.map(row)}</ul>
          </>
        )}
      </div>
      <div className="modal-foot">
        {disabled && <LoaderCircle className="spin" aria-label="Working" />}
        <button className="btn plain" type="button" disabled={disabled} onClick={() => open(null)}>
          {applied ? 'Done' : 'Cancel'}
        </button>
        {plan && (
          <button className="btn" type="button" disabled={disabled} onClick={reset}>
            {applied ? 'More mail' : 'Start over'}
          </button>
        )}
        {applied && next ? (
          <button className="btn primary" type="button" onClick={() => jump(next.id)}>
            Review next case
          </button>
        ) : plan && !applied && !!ready.length ? (
          <button className="btn primary" type="button" disabled={disabled} onClick={() => void apply()}>
            <Archive />
            {saving ? 'Processing…' : 'Process ' + ready.length + ' email' + (ready.length === 1 ? '' : 's')}
          </button>
        ) : (
          !plan &&
          !!files.length &&
          !disabled && (
            <button className="btn primary" type="button" onClick={() => void inspect(files)}>
              Preview again
            </button>
          )
        )}
      </div>
    </div>
  )
}
