'use client'
import { runtime } from './runtime'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, CheckCircle2, FileText, Sheet, TriangleAlert } from 'lucide-react'
import { current, usd, type DocumentFile } from '../domain/model'
import { reviewedSheet } from '../domain/scope'
import { comparePeriods } from '../domain/renewal'
import { fileURL, SourceLink, useWorkspace } from './shared'
import type { ReviewPlan } from '../domain/review'

/** Paint the exact horizontal band from the original PDF. Coordinates and
 * text originate in the selected attachment. Never draw a replacement label. */
function Band({ file, field, label }: { file: DocumentFile; field: string; label?: string }) {
  const { s, inspect } = useWorkspace()
  const mark = file.marks[field]
  const ref = useRef<HTMLCanvasElement>(null)
  const [state, set] = useState<'ready' | 'pending' | 'failed'>('pending')
  const url = fileURL(s, { file: file.id })
  useEffect(() => {
    const controller = new AbortController()
    const el = ref.current
    if (!mark || !el) return
    let task: import('pdfjs-dist').PDFDocumentLoadingTask | undefined
    let render: import('pdfjs-dist').RenderTask | undefined
    const signal = controller.signal
    async function paint() {
      const lib = await import('pdfjs-dist')
      if (signal.aborted) return
      lib.GlobalWorkerOptions.workerSrc = await runtime.pdfWorker()
      const res = await runtime.request(url, { signal, cache: 'no-store' })
      if (!res.ok) throw Error('Cannot retrieve original document.')
      const bytes = await res.arrayBuffer()
      if (signal.aborted) return
      task = lib.getDocument({
        data: new Uint8Array(bytes),
        useWasm: false,
        useSystemFonts: true,
        maxImageSize: 8_000_000,
        disableAutoFetch: true,
      })
      const pdf = await task.promise
      const page = await pdf.getPage(mark.page)
      if (signal.aborted) return
      const base = page.getViewport({ scale: 1 })
      const view = page.getViewport({ scale: Math.min(1800 / base.width, 2700 / base.height) })
      const left = Math.max(0, Math.min(0.055, mark.x - 0.026))
      const right = Math.min(1, Math.max(0.61, mark.x + mark.w + 0.038))
      const top = Math.max(0, mark.y - Math.max(0.009, mark.h * 0.78))
      const height = Math.min(1 - top, mark.h + 2 * Math.max(0.009, mark.h * 0.78))
      if (right <= left || height <= 0 || mark.w <= 0 || mark.h <= 0) throw Error('Check the original page.')
      const canvas = el!
      canvas.width = Math.ceil((right - left) * view.width)
      canvas.height = Math.ceil(height * view.height)
      render = page.render({
        canvas,
        viewport: view,
        transform: [1, 0, 0, 1, -left * view.width, -top * view.height],
      })
      await render.promise
      if (signal.aborted) return
      const c = canvas.getContext('2d')!
      c.globalCompositeOperation = 'multiply'
      c.fillStyle = '#fff0a3'
      c.fillRect(
        (mark.x - left) * view.width - 8,
        (mark.y - top) * view.height - 4,
        mark.w * view.width + 16,
        mark.h * view.height + 10,
      )
      c.globalCompositeOperation = 'source-over'
      set('ready')
      page.cleanup()
    }
    void paint()
      .catch(() => {
        if (!signal.aborted) set('failed')
      })
      .finally(() => {
        if (!signal.aborted) void task?.destroy().catch(() => {})
      })
    return () => {
      controller.abort()
      render?.cancel()
      void task?.destroy().catch(() => {})
    }
  }, [url, mark])
  if (!mark) return null
  return (
    <button
      className="paper-proof"
      data-source={file.kind}
      data-band={state}
      onClick={() => inspect({ file: file.id, field })}
    >
      <span>
        <FileText />
        {label || 'Application'} · page {mark.page}
        {mark.typedLabel ? ' · Typed value' : ''} <ArrowUpRight />
      </span>
      {state === 'pending' && <small>Opening the original row…</small>}
      {state === 'failed' && (
        <small>
          <TriangleAlert /> Check the original PDF
        </small>
      )}
      <canvas ref={ref} hidden={state !== 'ready'} aria-label={mark.text + ' in ' + file.name} />
    </button>
  )
}

function RenewalProof({ grid }: { grid: DocumentFile }) {
  const sheet = grid.sheet!,
    periods = comparePeriods(sheet)
  if (!periods) return null
  const { prior, proposed, rows, net, note } = periods
  const source = (cell: string, label: string) => (
    <SourceLink refTo={{ file: grid.id, field: cell }} label={label} />
  )
  const show = (n: number) => (n === 0 ? '—' : (n > 0 ? '+' : '−') + usd(Math.abs(n)))
  return (
    <div className="period-values" data-testid="period-values">
      <div className="period-info">
        <Sheet />
        <div>
          <b>{grid.name}</b>
          <span>
            {sheet.title} · {sheet.factor === 1000 ? 'USD thousands × 1,000' : 'Whole USD'}
          </span>
        </div>
      </div>
      <p>{note}</p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Location</th>
              <th>{source(prior.header, String(prior.year))}</th>
              <th>{source(proposed.header, String(proposed.year))}</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ site, prior: previous, delta }) => (
              <tr key={site.id} className={delta ? 'moved' : ''}>
                <th>{site.address}</th>
                <td>{source(previous.cell, usd(previous.amount))}</td>
                <td>{source(site.cell, usd(site.amount))}</td>
                <td>{show(delta)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>Total</th>
              <td>{source(prior.totalRef, usd(prior.total))}</td>
              <td>{source(sheet.totalRef, usd(sheet.total))}</td>
              <td>{show(net)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}

/** Verify raw workbook cells against a separately rendered application row.
 * A proposed pair is always explicitly identified as a preview. */
export function ValueProof({ plan, fold = false }: { plan?: ReviewPlan; fold?: boolean }) {
  const { s, inspect } = useWorkspace()
  const select = (kind: 'application' | 'schedule') => {
    const proposed = plan?.pairs
      .map((pair) => s.files.find((f) => f.id === pair.current))
      .find((f) => f?.kind === kind)
    return proposed ?? current(s, kind)
  }
  const form = select('application'),
    grid = select('schedule')
  const sheet = plan ? grid?.sheet : reviewedSheet(s)
  if (
    !form?.marks.value ||
    !grid ||
    !sheet?.total ||
    !form.application?.value ||
    form.problems.length ||
    grid.problems.length
  )
    return null
  const values = sheet.sites
  const same = form.application.value === sheet.total
  const sum = values.reduce((total, r) => total + (r.amount ?? 0), 0)
  const content = (
    <div className="proof-sheet">
      <Band key={form.id} file={form} field="value" />
      {sheet.renewal ? (
        <RenewalProof grid={grid} />
      ) : grid.type === 'pdf' ? (
        <>
          {values.map((v) => (
            <Band key={grid.id + v.id} file={grid} field={v.cell} label={v.address + ' · ' + usd(v.amount)} />
          ))}
          <Band file={grid} field={sheet.totalRef} label="Schedule total" />
          <div className="sum-line">
            <CheckCircle2 />
            <b>Location amounts</b>
            <strong>{usd(sum)}</strong>
          </div>
        </>
      ) : (
        <div className="extract">
          <div className="ex-head">
            <Sheet />
            {sheet.title}
            <span>{sheet.factor === 1000 ? 'USD thousands × 1,000' : 'Whole USD'}</span>
          </div>
          <div className="cell-list scroll">
            {values.map((v) => {
              const raw = sheet.rows.flat().find((x) => x.r === v.cell)?.value
              const readable =
                raw && /^\d+(?:\.\d+)?$/.test(raw)
                  ? Number(raw).toLocaleString('en-US', { maximumFractionDigits: 3 })
                  : raw
              return (
                <button
                  key={v.cell}
                  data-source={v.cell}
                  onClick={() => inspect({ file: grid.id, field: v.cell })}
                >
                  <span>{v.cell}</span>
                  <span>{v.address}</span>
                  <b>{readable || 'Check cell'}</b>
                  <ArrowUpRight />
                </button>
              )
            })}
          </div>
          <button
            className="sum-line"
            onClick={() => inspect({ file: grid.id, field: sheet.totalRef })}
            data-source={sheet.totalRef}
          >
            {same && sum === sheet.total ? <CheckCircle2 /> : <TriangleAlert />}
            <b>{same ? 'Rows agree with application' : 'Rows differ from application'}</b>
            <strong>{usd(sum)}</strong>
            <ArrowUpRight />
          </button>
        </div>
      )}
    </div>
  )
  if (fold)
    return (
      <details className="proof-fold">
        <summary>
          {grid.scan ? (
            'Inspect original pages and location amounts'
          ) : (
            <>
              See original PDF row and {values.length} location {values.length === 1 ? 'cell' : 'cells'}
            </>
          )}
        </summary>
        {content}
      </details>
    )
  return content
}
