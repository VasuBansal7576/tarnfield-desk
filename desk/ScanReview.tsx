'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, FileScan, LoaderCircle, ShieldCheck } from 'lucide-react'
import { type DocumentFile, type ScanRow, DeskError, usd } from '../domain/model'
import { scanCandidates, readScans, currencyChallenge } from '../domain/scan'
import { Modal, Footer, Hint, useWorkspace } from './shared'
import { readLocal } from './readLocal'

type PageSet = Awaited<ReturnType<typeof readLocal>>
type Result = PageSet & { form?: DocumentFile; grid?: DocumentFile; problem?: string }

function CheckReading({ reading }: { reading: PageSet }) {
  const { s, open } = useWorkspace()
  const [typed, type] = useState('')
  const [confirmed, confirm] = useState('')
  const extra = currencyChallenge(reading.files)
  if (extra && !confirmed) {
    const doc = s.files.find((f) => f.id === extra.file.id)!
    return (
      <>
        <div className="scan-pair scroll">
          <ImagePage canvas={reading.images.get(doc.id + '-1')!} active={extra.row} />
          <div className="scan-values scroll">
            <small>Original · {doc.name} · page 1 of 2</small>
            <Hint tone="amber">
              The currency code was unclear. Read it directly from the highlighted row. If you cannot tell,
              request manual review.
            </Hint>
            <label className="field">
              Three-letter currency code on the scan
              <input
                className="input"
                maxLength={3}
                autoComplete="off"
                data-testid="scan-currency"
                value={typed}
                onChange={(e) => type(e.target.value.trim().toUpperCase())}
              />
            </label>
            <small>
              The original image, both machine readings and the code you confirm will stay with this case.
            </small>
          </div>
        </div>
        <div className="modal-foot">
          <button className="link" onClick={() => open('manual')}>
            Request manual review
          </button>
          <button
            className="btn primary"
            data-testid="scan-currency-check"
            disabled={!/^[A-Z]{3}$/.test(typed)}
            onClick={() => confirm(typed)}
          >
            Check my entry <ArrowRight />
          </button>
        </div>
      </>
    )
  }
  const files = reading.files.map((f) => (extra?.file === f ? { ...f, keyedCurrency: confirmed } : f))
  let review: Result
  try {
    const { form, grid } = readScans(s, files)
    review = { ...reading, files, form, grid }
  } catch (e) {
    review = {
      ...reading,
      files,
      problem: e instanceof DeskError ? e.message : 'This document needs manual review.',
    }
  }
  return <Transcription result={review} />
}

function ImagePage({ canvas, active }: { canvas: HTMLCanvasElement; active?: ScanRow }) {
  const holder = useRef<HTMLDivElement>(null)
  const glow = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = holder.current!
    frame.replaceChildren(canvas)
    return () => frame.replaceChildren()
  }, [canvas])
  useEffect(() => {
    glow.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <div className="scan-side scroll">
      <div className="scan-page">
        <div ref={holder} />
        {active && (
          <div
            className="scan-glow"
            ref={glow}
            style={{
              left: active.x * 100 + '%',
              top: active.y * 100 + '%',
              width: active.w * 100 + '%',
              height: active.h * 100 + '%',
            }}
          />
        )}
      </div>
    </div>
  )
}

const labels: Record<string, string> = {
  insured: 'Applicant',
  insured2: 'Named insured',
  industry: 'Business activity',
  lines: 'Lines requested',
  term: 'Policy term',
  sales: 'Annual sales',
  premium: 'Expiring premium',
  basis: 'Basis',
  currency: 'Currency',
  value: 'Insured value',
  gl: 'GL per occurrence',
  aggregate: 'GL aggregate',
  signed: 'Signed',
}
function tip(f: DocumentFile, page: number) {
  if (f.application)
    return page === 1
      ? 'Annual sales are separate from insured property. Check who is covered and for what term.'
      : 'Check the insured amount separately from the liability limits.'
  return page === 1
    ? 'The expiring premium is last year’s price. It does not count toward the insured value.'
    : 'Sum the building and stock on each row. Check against the printed total and the application.'
}
function Transcription({ result }: { result: Result }) {
  const { s, open, busy, run } = useWorkspace()
  const [pageIndex, pick] = useState(0)
  const [accepted, check] = useState<number[]>([])
  const [highlight, point] = useState('')
  const pages = (result.form && result.grid ? [result.form, result.grid] : scanCandidates(s)).flatMap(
    (file, i) =>
      [1, 2].map((page) => ({
        file,
        page,
        label:
          (result.problem ? 'File ' + (i + 1) : file.application ? 'Application' : 'Schedule') + ' · ' + page,
      })),
  )
  const { file, page } = pages[pageIndex]
  const entries = result.files.find((f) => f.id === file.id)!.rows.filter((r) => r.page === page)
  const values = Object.entries(file.marks)
    .filter(([, v]) => v.page === page)
    .sort((a, b) => a[1].y - b[1].y)
  const baseline = Object.keys(file.marks).find(
    (k) => ['sales', 'value', 'Property total', 'premium'].includes(k) && file.marks[k].page === page,
  )
  const selected = highlight || baseline || values[0]?.[0] || ''
  const active = entries.find((r) => r.y === file.marks[selected]?.y)
  const sheet = result.grid?.sheet
  const conflict = sheet?.total !== result.form?.application?.value
  const done = accepted.length === 4
  function change(i: number) {
    pick(i)
    point('')
  }
  function checked() {
    const next = [...new Set(accepted.concat(pageIndex))]
    check(next)
    const nextPage = pages.findIndex((_, i) => !next.includes(i))
    if (nextPage !== -1) change(nextPage)
  }
  return (
    <>
      <div className="scan-tabs">
        {pages.map((p, i) => (
          <button key={i} aria-pressed={pageIndex === i} onClick={() => change(i)}>
            {accepted.includes(i) && <Check />}
            {p.label}
          </button>
        ))}
      </div>
      <div className="scan-pair scroll">
        <ImagePage key={pageIndex} canvas={result.images.get(file.id + '-' + page)!} active={active} />
        <div key={pageIndex + '-reading'} className="scan-values scroll">
          <small>
            Original · {file.name} · page {page} of 2
          </small>
          {result.problem ? (
            <>
              <Hint tone="amber">{result.problem} No values will be used.</Hint>
              {entries.map((r, i) => (
                <p key={i}>{r.text}</p>
              ))}
            </>
          ) : (
            <>
              <p>{tip(file, page)}</p>
              <div className="scan-rows">
                {values.map(([key, v]) => (
                  <button key={key} aria-pressed={selected === key} onClick={() => point(key)}>
                    <span>{labels[key] ?? key}</span>
                    <strong>{v.text}</strong>
                  </button>
                ))}
              </div>
              {file.sheet && page === 2 && sheet && (
                <div className="scan-sum">
                  {sheet.sites.map((t) => (
                    <div key={t.id}>
                      {t.id}
                      <strong>{usd(t.amount)}</strong>
                    </div>
                  ))}
                  <div>
                    {conflict ? 'Schedule total' : 'Matches application'}
                    <strong>{usd(sheet.total)}</strong>
                  </div>
                </div>
              )}
              {conflict && page === 2 && (
                <Hint tone="amber">
                  The application shows {usd(result.form?.application?.value)} and the schedule shows{' '}
                  {usd(sheet?.total)}. Confirming the transcription keeps the handoff blocked and prepares a
                  request for corrected forms.
                </Hint>
              )}
              <small>
                {active && <>Selected row · OCR score {active.confidence}/100. </>}Check all fields against
                the original. If any are wrong, use manual review.
              </small>
            </>
          )}
        </div>
      </div>
      <div className="modal-foot">
        <button className="link" disabled={busy} onClick={() => open('manual')}>
          Request manual review
        </button>
        {!result.problem && (
          <>
            <span className="dim">{accepted.length} of 4 pages checked</span>
            {done ? (
              <button
                className="btn primary"
                data-testid="scan-save"
                disabled={busy}
                onClick={() =>
                  void run(
                    { op: 'act', action: { type: 'scan', files: result.files, approve: true } },
                    conflict
                      ? 'Scans checked. Ask the broker which total is correct.'
                      : 'Scans checked. Verify the insured value before handoff.',
                  )
                }
              >
                <ShieldCheck />
                {conflict ? 'Record discrepancy' : 'Confirm transcription'}
              </button>
            ) : (
              <button className="btn primary" data-testid="scan-next" disabled={busy} onClick={checked}>
                {accepted.includes(pageIndex) ? 'Next unchecked page' : 'I checked this page'} <ArrowRight />
              </button>
            )}
          </>
        )}
      </div>
    </>
  )
}

export function ScanReview() {
  const { s, open } = useWorkspace()
  const [failure, failed] = useState('')
  const [reading, progress] = useState({ number: 0, message: 'Loading the local reader…' })
  const [result, ready] = useState<PageSet>()
  // A case update invalidates the review rather than silently replacing a page.
  const [original] = useState(s)
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
      failed('The local reader timed out. Review the originals manually.')
    }, 65000)
    void readLocal(original, controller.signal, (number, message) => {
      if (!controller.signal.aborted) progress({ number, message })
    })
      .then((r) => {
        if (!controller.signal.aborted) ready(r)
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          failed(
            e instanceof DeskError
              ? e.message
              : 'The local reader could not process these scans. Check the originals manually.',
          )
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [original])
  const mismatch = original.id !== s.id || original.rev !== s.rev
  return (
    <Modal
      title="Check the scanned pages"
      subtitle="Local text recognition · confirm each page against the original"
      wide={result ? 'viewer scan-window' : 'large'}
    >
      {failure || mismatch ? (
        <>
          <div className="modal-body">
            <Hint tone="amber">{failure || 'The submission changed. Reopen the current case.'}</Hint>
          </div>
          <Footer>
            {!mismatch && (
              <button className="btn primary" onClick={() => open('manual')}>
                Request manual review
              </button>
            )}
          </Footer>
        </>
      ) : result ? (
        <CheckReading reading={result} />
      ) : (
        <>
          <div className="modal-body stack scan-loading" role="status">
            <FileScan />
            <strong>
              <LoaderCircle className="spin" />
              {reading.message}
            </strong>
            <progress max={4} value={reading.number + 0.25} />
            <p>The reader runs on this device. Nothing enters the case until you confirm all four pages.</p>
          </div>
          <Footer>{null}</Footer>
        </>
      )}
    </Modal>
  )
}
