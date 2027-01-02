'use client'
import { runtime } from './runtime'
import { externalMessages, settled } from '../domain/delivery'
import { hasOpenHold } from '../domain/scope'
import { RequestTracker } from './BrokerReview'
import { useEffect, useState, useRef } from 'react'
import {
  ScanSearch,
  ChevronLeft,
  ChevronRight,
  Download,
  FileClock,
  Flag,
  Inbox,
  LoaderCircle,
  TriangleAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  DOC_TYPES,
  INTENTS,
  PEOPLE,
  activeFiles,
  lines,
  source,
  usd,
  type Cell,
  type DocumentFile,
  type Message,
  type Source,
} from '../domain/model'
import {
  Avatar,
  Chip,
  DocIcon,
  Hint,
  Modal,
  docValue,
  fileURL,
  initials,
  isClosed,
  mainField,
  shortId,
  timestamp,
  useWorkspace,
  versionOptions,
} from './shared'

type PDFDoc = import('pdfjs-dist').PDFDocumentProxy
function PdfViewer({ file, field }: { file: DocumentFile; field: string }) {
  const { s } = useWorkspace()
  const [pdf, setPDF] = useState<PDFDoc>()
  const [error, fail] = useState('')
  const [zoom, setZoom] = useState(1)
  const [page, turn] = useState(file.marks[field]?.page || 1)
  const [ready, setReady] = useState(false)
  const [active, pick] = useState(field)
  const canvas = useRef<HTMLCanvasElement>(null)
  const spot = useRef<HTMLDivElement>(null)
  const mark = file.marks[active]
  const url = fileURL(s, { file: file.id })
  useEffect(() => {
    let alive = true,
      cleanup: (() => void) | undefined
    async function load() {
      try {
        const lib = await import('pdfjs-dist')
        lib.GlobalWorkerOptions.workerSrc = await runtime.pdfWorker()
        const res = await runtime.request(url)
        if (!res.ok) throw Error('Source unavailable.')
        const data = new Uint8Array(await res.arrayBuffer())
        if (!alive) return
        const task = lib.getDocument({
          data,
          useWasm: false,
          useSystemFonts: true,
          maxImageSize: 8_000_000,
          disableAutoFetch: true,
        })
        cleanup = () => {
          void task.destroy().catch(() => {})
        }
        const doc = await task.promise
        if (alive) setPDF(doc)
      } catch {
        if (alive) fail('The browser could not render this copy. Download the original to verify it.')
      }
    }
    void load()
    return () => {
      alive = false
      cleanup?.()
    }
  }, [url])
  useEffect(() => {
    if (!pdf || !canvas.current) return
    const element = canvas.current
    let alive = true,
      cancel: (() => void) | undefined
    setReady(false)
    async function draw() {
      try {
        const p = await pdf!.getPage(page)
        if (!alive) return
        const base = p.getViewport({ scale: 1 })
        const viewport = p.getViewport({ scale: Math.min(1800 / base.width, 2900 / base.height) })
        element.width = viewport.width
        element.height = viewport.height
        const task = p.render({ canvas: element, viewport })
        cancel = () => task.cancel()
        await task.promise
        if (alive) setReady(true)
      } catch {
        if (alive) fail('Preview unavailable. Use the download link to inspect the source file.')
      }
    }
    void draw()
    return () => {
      alive = false
      cancel?.()
    }
  }, [pdf, page])
  useEffect(() => {
    if (ready && spot.current) spot.current.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [ready, active, zoom])
  return (
    <>
      <div className="viewer-tools">
        <div className="tool-group">
          <button
            className="icon-btn"
            disabled={!pdf || page <= 1}
            aria-label="Previous page"
            onClick={() => turn(page - 1)}
          >
            <ChevronLeft />
          </button>
          <span>
            Page {page} of {pdf?.numPages || file.pages || '…'}
          </span>
          <button
            className="icon-btn"
            disabled={!pdf || page >= pdf.numPages}
            aria-label="Next page"
            onClick={() => turn(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="tool-group">
          <button
            className="icon-btn"
            disabled={zoom <= 0.75}
            aria-label="Zoom out"
            onClick={() => setZoom(zoom - 0.25)}
          >
            <ZoomOut />
          </button>
          {Math.round(zoom * 100)}%
          <button
            className="icon-btn"
            disabled={zoom >= 2}
            onClick={() => setZoom(zoom + 0.25)}
            aria-label="Zoom in"
          >
            <ZoomIn />
          </button>
        </div>
        <a className="link" href={url} download>
          <Download />
          Original PDF
        </a>
      </div>
      <div className="viewer-body">
        <div className="paper-scroll scroll">
          {error ? (
            <Hint tone="amber">{error}</Hint>
          ) : (
            !ready && (
              <div className="render-wait">
                <LoaderCircle className="spin" />
                Opening original PDF…
              </div>
            )
          )}
          <div
            className="paper"
            style={{ width: zoom * 100 + '%', visibility: ready ? 'visible' : 'hidden' }}
          >
            <canvas ref={canvas} aria-label={file.name + ' page ' + page} />
            {ready && mark?.page === page && (
              <div
                ref={spot}
                data-testid="highlight"
                title={mark.text}
                className="highlight"
                style={{
                  left: (mark.x - 0.006) * 100 + '%',
                  top: (mark.y - 0.002) * 100 + '%',
                  width: (mark.w + 0.012) * 100 + '%',
                  height: (mark.h + 0.009) * 100 + '%',
                }}
              />
            )}
          </div>
        </div>
        <div className="viewer-notes scroll">
          <h3>Source fields</h3>
          {!!file.typedFields && (
            <p>
              {file.typedFields} typed entries matched their visible labels and saved values. Check the
              original form.
            </p>
          )}
          {file.concerns?.map((c) => (
            <p className="pdf-warning" key={c.field}>
              {c.detail}
            </p>
          ))}
          {file.scan && <p>Local OCR · assistant checked. Verify against this page.</p>}
          {file.scan?.keyedCurrency && (
            <p>
              Currency entered by assistant · {file.scan.keyedCurrency}.{' '}
              {file.scan.rows
                .filter((r) => r.closer)
                .map((r) => [r.text, r.closer!.text].join(' → '))
                .join(', ')}
            </p>
          )}
          {Object.entries(file.marks)
            .filter(([, m]) => m?.text)
            .map(([key, m]) => (
              <button
                key={key}
                className={key === active ? 'selected' : ''}
                onClick={() => {
                  pick(key)
                  turn(m.page)
                }}
              >
                <small>
                  {key.startsWith('check') ? 'Check this entry' : labels[key] || key}
                  {m.typedLabel ? ' · Typed' : ''} · p. {m.page}
                </small>
                <strong>{m.text}</strong>
              </button>
            ))}
          {!Object.keys(file.marks).length && <p>There are no verified fields in this document.</p>}
        </div>
      </div>
    </>
  )
}
const labels: Record<string, string> = {
  insured: 'Named insured',
  insured2: 'Named insured',
  basis: 'Valuation',
  premium: 'Expiring premium',
  signed: 'Signature',
  currency: 'Currency',
  term: 'Effective date',
  value: 'Total insured value',
  gl: 'Liability limit',
  industry: 'Industry',
  lines: 'Coverage',
  broker: 'Broker',
  issued: 'Issued',
  start: 'History starts',
  end: 'History ends',
  paid: 'Paid',
  reserve: 'Open reserves',
  claims: 'Claims',
  description: 'Description',
  aggregate: 'GL aggregate',
  sales: 'Sales',
  date: 'Loss date',
  status: 'Status',
  incurred: 'Total incurred',
}
function isInRange(address: string, range: string) {
  const [from, to] = range.split(':')
  return to
    ? from[0] === address[0] &&
        Number(address.slice(1)) >= Number(from.slice(1)) &&
        Number(address.slice(1)) <= Number(to.slice(1))
    : address === from
}
function SheetViewer({ file, field }: { file: DocumentFile; field: string }) {
  const { s } = useWorkspace()
  const sheet = file.sheet!
  const [selected, setCell] = useState(field || sheet.totalRef)
  const cell = sheet.rows.flat().find((c) => c.r === selected)
  const area = useRef<HTMLDivElement>(null)
  useEffect(() => {
    area.current?.querySelector('.cell-active')?.scrollIntoView({ block: 'center', inline: 'center' })
  }, [selected])
  const cols = Math.max(...sheet.rows.map((r) => r.length))
  const header = Number(sheet.sites[0].cell.slice(1)) - 2
  const value = (c: Cell) =>
    /^\d{4,}(\.\d+)?$/.test(c.value) ? Number(c.value).toLocaleString('en-US') : c.value
  return (
    <>
      <div className="viewer-tools">
        <b>{sheet.title}</b>
        <span>{sheet.factor === 1000 ? 'USD thousands · × 1,000' : 'Whole USD'}</span>
        <a className="link" href={fileURL(s, { file: file.id })} download>
          <Download />
          Original XLSX
        </a>
      </div>
      <div className="formula">
        <b>{selected}</b>
        <i>fx</i>
        <span>
          {cell?.formula ||
            cell?.value ||
            (selected.includes(':') ? 'Sum of selected locations' : 'Empty cell')}
        </span>
      </div>
      <div ref={area} className="sheet-scroll scroll">
        <table className="sheet">
          <thead>
            <tr>
              <th></th>
              {Array.from({ length: cols }, (_, i) => (
                <th key={i}>{String.fromCharCode(65 + i)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((r, i) => {
              const only = r.filter((c) => c.value).length === 1 && r[0]?.value
              return (
                <tr className={i === header ? 'col-header' : ''} key={i}>
                  <th>{i + 1}</th>
                  {r.slice(0, only ? 1 : undefined).map((c) => (
                    <td
                      key={c.r}
                      colSpan={only ? cols : undefined}
                      className={isInRange(c.r, selected) ? 'cell-active' : ''}
                    >
                      <button
                        className={/^[\d.]+$/.test(c.value) ? 'numeric' : ''}
                        data-cell={c.r}
                        onClick={() => setCell(c.r)}
                        title={c.r + ' ' + c.value}
                      >
                        {value(c)}
                      </button>
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="summary-strip">
        <div>
          <small>Independently summed</small>
          <strong>{usd(sheet.total)}</strong>
        </div>
        <div>
          <small>From {sheet.sites.length} location rows</small>
          <span>{sheet.sites.map((t) => t.cell).join(' + ')}</span>
        </div>
        {sheet.printed !== null && (
          <div>
            <small>Printed total at {sheet.totalRef}</small>
            <strong>{usd(sheet.printed)}</strong>
          </div>
        )}
      </div>
      {!!sheet.extraSheets.length && (
        <div className="minor-line">Excluded prior-term sheet · {sheet.extraSheets.join(', ')}</div>
      )}
    </>
  )
}
function MailLines({ m, focus }: { m: Message; focus?: string }) {
  return (
    <div className="line-mail">
      {lines(m).map((line) => (
        <div
          className={focus === line.id || (!focus && m.reading.lines.includes(line.id)) ? 'emphasis' : ''}
          key={line.id}
        >
          <code>{line.id}</code>
          <span>
            {line.id.endsWith('.S') && <b>Subject · </b>}
            {line.text}
          </span>
        </div>
      ))}
    </div>
  )
}
function Reading({ m }: { m: Message }) {
  const { s } = useWorkspace()
  const loc = activeFiles(s).find((d) => d.sheet)?.sheet?.sites
  return (
    <div className="reading">
      <div className="row between wrap">
        <b>{INTENTS[m.reading.intent]}</b>
        <small>{m.reading.version}</small>
      </div>
      <p>{m.reading.explanation}</p>
      {m.reading.edits.map((e, i) => (
        <p key={i}>
          {e.action.toUpperCase()} · {e.component === 'whole' ? 'whole location' : e.component} ·{' '}
          {loc?.[Number(e.site.slice(1)) - 1]?.address || e.site}
        </p>
      ))}
    </div>
  )
}
export function Evidence({ refTo }: { refTo: Source }) {
  const { s, inspect } = useWorkspace()
  const file = s.files.find((t) => t.id === refTo.file)
  const m = s.messages.find((t) => 'mail-' + t.number === refTo.file)
  if (m)
    return (
      <Modal
        title={m.from + ' · Message ' + m.number}
        subtitle={m.sender + (m.at ? ' · ' + timestamp(m.at) : '')}
        exit={() => inspect(null)}
        wide="large"
      >
        <div className="modal-body scroll">
          <MailLines m={m} focus={refTo.field} />
          <Reading m={m} />
          <ReviewerFlags m={m} />
          <a className="link" href={fileURL(s, { mail: m.number })} download>
            <Download />
            Original email
          </a>
        </div>
      </Modal>
    )
  if (!file) return null
  const info =
    (s.retired.includes(file.id) ? 'Replaced · ' : '') +
    'Message ' +
    file.mail +
    ' · ' +
    Math.max(1, Math.round(file.size / 1024)) +
    ' KB · SHA-256 ' +
    shortId(file.id) +
    '…'
  return (
    <Modal
      title={file.name}
      subtitle={info}
      wide={'viewer ' + (file.type === 'xlsx' ? 'book' : '')}
      exit={() => inspect(null)}
    >
      {!!file.problems.length && (
        <div className="file-problems">
          <TriangleAlert />
          {file.problems.join(' ')}
        </div>
      )}
      {file.type === 'pdf' ? (
        <PdfViewer file={file} field={refTo.field} />
      ) : file.sheet ? (
        <SheetViewer file={file} field={refTo.field} />
      ) : (
        <div className="modal-body">
          <p>This attachment needs manual review.</p>
          <a className="link" download href={fileURL(s, { file: file.id })}>
            Download original
          </a>
        </div>
      )}
    </Modal>
  )
}

function FileCard({ file }: { file: DocumentFile }) {
  const { inspect, s } = useWorkspace()
  return (
    <div className={'card file-card ' + (s.retired.includes(file.id) ? 'retired' : '')}>
      <div className="file-header">
        <DocIcon file={file} />
        <div>
          <h3>{file.name}</h3>
          <p>
            {DOC_TYPES[file.kind]} · Message {file.mail} · {Math.max(1, Math.round(file.size / 1024))} KB
          </p>
        </div>
        <Chip tone={s.retired.includes(file.id) ? 'gray' : file.problems.length ? 'orange' : 'green'}>
          {s.retired.includes(file.id) ? 'Replaced' : file.problems.length ? 'Check file' : 'Current'}
        </Chip>
      </div>
      <div className="file-attr">
        <span>{file.insured || 'No confirmed name'}</span>
        <strong>{docValue(file)}</strong>
      </div>
      {file.problems.map((p, i) => (
        <p className="warm" key={i}>
          {p}
        </p>
      ))}
      <div className="file-attr">
        <button className="link" onClick={() => inspect(source(file, mainField(file)))}>
          Inspect source
          <ScanSearch />
        </button>
        <code title={file.id}>SHA-256 {shortId(file.id)}…</code>
        <a
          className="icon-btn"
          download
          title="Download original"
          aria-label={'Download ' + file.name}
          href={fileURL(s, { file: file.id })}
        >
          <Download />
        </a>
      </div>
    </div>
  )
}
export function FileTab() {
  const { s, open, data } = useWorkspace()
  const retired = s.files.filter((t) => s.retired.includes(t.id))
  return (
    <div className="stack">
      <div className="row between wrap">
        <h2>Incoming attachments</h2>
        {versionOptions(s).length > 0 && data.role === 'assistant' && s.stage === 'review' && (
          <button className="btn" onClick={() => open('versions')}>
            <FileClock />
            Compare versions
          </button>
        )}
      </div>
      <div className="file-grid">
        {activeFiles(s).map((file) => (
          <FileCard key={file.id} file={file} />
        ))}
      </div>
      {!s.files.length && (
        <Hint tone="amber">There are no attachments. Ask the broker for the missing documents.</Hint>
      )}
      {!!retired.length && (
        <>
          <h2>Earlier versions</h2>
          <div className="file-grid">
            {retired.map((file) => (
              <FileCard key={file.id} file={file} />
            ))}
          </div>
        </>
      )}
      <Hint>
        The document reader keeps one copy of identical attachments. Every original email is available in
        Messages, including repeat attachments and earlier versions.
      </Hint>
    </div>
  )
}
function ReviewerFlags({ m }: { m: Message }) {
  const { s } = useWorkspace()
  return (
    <>
      {s.readingFlags
        ?.filter((f) => f.turn === m.number)
        .map((f) => (
          <div key={f.kind} className="review-flag">
            <Flag />
            <div>
              <b>
                {PEOPLE[f.by].name} flagged {f.line} · {f.kind === 'hold' ? 'Pause' : 'Clarification'}
              </b>
              <p>{f.reason}</p>
            </div>
          </div>
        ))}
    </>
  )
}
function Received({ m }: { m: Message }) {
  const { s, inspect, open, data } = useWorkspace()
  const canFlag =
    m.number === s.messages.length &&
    data.role === s.owner &&
    s.stage !== 'manual' &&
    !isClosed(s) &&
    !hasOpenHold(s)
  return (
    <section className="card mail-card">
      <div className="mail-head">
        <span className="avatar brokerpic">{initials(m.from)}</span>
        <div>
          <h3>{m.from}</h3>
          <p>{m.sender}</p>
        </div>
        <time>{m.at ? timestamp(m.at) : 'Date unavailable'}</time>
        <a className="icon-btn" download aria-label="Download email" href={fileURL(s, { mail: m.number })}>
          <Download />
        </a>
      </div>
      <MailLines m={m} />
      <div className="source-row">
        {s.files
          .filter((f) => f.mail === m.number)
          .map((f) => (
            <button className="btn compact" key={f.id} onClick={() => inspect(source(f, mainField(f)))}>
              <DocIcon file={f} small />
              {f.name}
            </button>
          ))}
      </div>
      <Reading m={m} />
      <ReviewerFlags m={m} />
      {canFlag && (
        <button className="link flag-link" onClick={() => open('flag')} data-testid="mail-flag">
          <Flag />
          Flag instruction
        </button>
      )}
    </section>
  )
}
export function MailTab() {
  const { s, data, open } = useWorkspace()
  const canAdd = data.role === 'assistant' && !settled(s)
  return (
    <div className="stack thread">
      <div className="row between wrap">
        <h2>Broker correspondence</h2>
        {canAdd && (
          <button className="btn" onClick={() => open('reply')}>
            <Inbox />
            Add broker reply
          </button>
        )}
      </div>
      <RequestTracker thread />
      {s.draft && (
        <section className="card mail-card">
          <div className="row between">
            <Chip tone="orange">Draft · not sent</Chip>
            {canAdd && (
              <button className="link" onClick={() => open('draft')}>
                Edit draft
              </button>
            )}
          </div>
          <p className="pre-line">{s.draft}</p>
        </section>
      )}
      {s.messages
        .slice()
        .reverse()
        .map((m) => (
          <div className="stack" key={m.hash}>
            {externalMessages(s)
              .filter((x) => x.turn === m.number)
              .reverse()
              .map((o) => (
                <section className="card mail-card outbound" key={o.time}>
                  <div className="mail-head">
                    <Avatar role={o.by} />
                    <div>
                      <h3>
                        {PEOPLE[o.by].name}{' '}
                        <Chip tone="blue" dot={false}>
                          {'receipt' in o
                            ? 'Decision response · simulated'
                            : o.reminder
                              ? 'Simulated follow-up'
                              : 'Simulated send'}
                        </Chip>
                      </h3>
                      <p>To {o.to}</p>
                    </div>
                    <time>{timestamp(o.time)}</time>
                  </div>
                  <h3>{o.subject}</h3>
                  <p className="pre-line">{o.body}</p>
                </section>
              ))}
            <Received m={m} />
          </div>
        ))}
    </div>
  )
}
