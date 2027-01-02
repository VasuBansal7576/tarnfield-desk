'use client'
import { type ReactNode } from 'react'
import { citeOptions, type CitedFact } from '../domain/cited'
import type { Source } from '../domain/model'
import { SourceLink, useWorkspace } from './shared'

const shortList = (item: CitedFact) =>
  Array.from(new Set(item.values.map((c) => c.text))).join(item.id.startsWith('change-') ? ' → ' : ' · ')
export function CiteEvidence({ value, set }: { value: string[]; set: (x: string[]) => void }) {
  const { s, busy } = useWorkspace()
  const brief = s.verification?.brief
  if (!brief) return null
  const rows = citeOptions(brief)
  return (
    <details className="cite-pick" data-testid="cite-evidence">
      <summary>
        {value.length ? 'Evidence cited · ' + value.length : 'Cite evidence'}
        <span>{value.length ? 'Edit' : 'Optional'}</span>
      </summary>
      <p>Choose the facts you relied on. Your explanation and the original references stay together.</p>
      <div className="cite-list">
        {rows.map((row) => {
          const chosen = value.includes(row.id)
          return (
            <label key={row.id}>
              <input
                type="checkbox"
                data-cite={row.id}
                checked={chosen}
                disabled={busy || (!chosen && value.length >= 30)}
                onChange={() => set(chosen ? value.filter((id) => id !== row.id) : [...value, row.id])}
              />
              <span>
                <b>{row.label}</b>
                <small>{shortList(row)}</small>
              </span>
            </label>
          )
        })}
      </div>
      <button
        type="button"
        className="link"
        onClick={(e) => {
          const node = e.currentTarget.closest('details')
          if (node) {
            node.open = false
            node.querySelector('summary')?.focus()
          }
        }}
      >
        Done
      </button>
    </details>
  )
}

export function Cited({
  rows,
  link,
  title = 'Evidence cited',
}: {
  rows?: CitedFact[]
  link?: (label: string, ref: Source) => ReactNode
  title?: string
}) {
  if (!rows?.length) return null
  return (
    <details className="cited-list">
      <summary>
        {title} · {rows.length}
      </summary>
      {rows.map((r) => (
        <div key={r.id}>
          <strong>{r.label}</strong>
          <div>
            {r.values.map((c, i) => {
              const text = r.id === 'total' ? (i ? 'Schedule' : 'Application') + ' · ' + c.text : c.text
              return (
                <span key={i}>
                  {i > 0 && r.id.startsWith('change-') && ' → '}
                  {link ? link(text, c.source) : <SourceLink refTo={c.source}>{text}</SourceLink>}
                </span>
              )
            })}
          </div>
        </div>
      ))}
    </details>
  )
}
