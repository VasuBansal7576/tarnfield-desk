import {
  GUIDE,
  PEOPLE,
  status,
  usd,
  type Snapshot,
  type Source,
  type DocumentFile,
  type Message,
} from './model'
import type { Citation, FactRow } from './brief'
import { brokerLog, pendingNotice } from './delivery'
import { serviceClock } from './service'
import { pinned } from '../agent/note'
import { modelName } from '../agent/version'
import { actions } from './transfers'
import { hasPolicyRecord } from './policy'

const esc = (t: unknown) =>
  String(t ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const when = (n: number) =>
  new Date(n)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d{3}Z$/, ' UTC')
const styles = `
*{box-sizing:border-box}html{scroll-padding-top:2em}
body{font:15px/1.55 -apple-system,BlinkMacSystemFont,Arial,sans-serif;color:#1b3336;background:#f3f6f4;margin:auto;max-width:980px;padding:32px;overflow-wrap:anywhere}
header{background:#103e3a;color:white;border-radius:15px;padding:28px 32px}
header a,header small{color:#c2e8da}h1{font-size:30px;letter-spacing:-1px;margin:10px 0 18px;line-height:1.22}
h2{font-size:20px;letter-spacing:-.5px;margin:0 0 12px}h3,p,ul{margin:6px 0}
h3{font-size:16px}a{color:#006758;text-underline-offset:3px}nav{display:flex;flex-wrap:wrap;gap:16px;margin-top:16px}
section{background:white;padding:24px 32px;margin:14px 0;border:1px solid #dce6e0;border-radius:14px}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:0}
dt,.k{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;color:#97d5bf}dd{margin:1px 0 0;font-size:18px;font-weight:600}
article{border-top:1px solid #e6ebe8;padding:12px 0;break-inside:avoid}small,footer{color:#5b706d}
article>p,blockquote{white-space:pre-wrap}code{font-size:12px}blockquote,aside{margin:8px 0;background:#eff7f4;padding:13px 16px;border-left:3px solid #227866}
table{width:100%;font-size:14px;border-collapse:collapse}td,th{padding:9px 6px;border-top:1px solid #e5ece9;text-align:left;vertical-align:top}th{width:26%;font-weight:550}
[id]{scroll-margin-top:1.5em}tr:target,article:target,.warn,.line:target{background:#fff1be;box-shadow:inset 4px 0 #ae5606}
.line{display:block;white-space:pre-wrap;padding:4px 8px}.line small{display:inline-block;min-width:54px;color:#385955;font:12px monospace}
caption{text-align:left;font-size:13px;color:#385955;padding:12px 0}.back{display:inline-block;margin-top:6px;font-size:13px}
.refs{display:flex;flex-wrap:wrap;gap:10px}.refs a{padding:2px 5px;border-radius:4px;background:#d6f3eb}code{word-break:break-all}
@media print{.back{display:none}}small{display:block}tr{break-inside:avoid}
@media(max-width:620px){body{padding:8px}header,section{padding:16px}td,th{display:block;width:100%}td{border:0;padding-top:0}}
@media print{body{padding:0;background:#fff;font-size:12px}header,.k,header small,header a,dt{background:white;color:#103e3a}section,header{border:0;padding:0}h2,h3{break-after:avoid}nav{display:none}}
`

export function auditText(history: Snapshot[]) {
  const current = history.at(-1)!.state
  return [
    current.id + '  |  ' + current.analysis.insured,
    'Tarnfield Commercial Insurance · simulated file',
    'Review date ' + GUIDE.asOf + ' · ' + GUIDE.version,
    'Confirmed total  ' + usd(current.verification?.value),
    'Last guidance  ' + current.analysis.recommendation,
    'Stage  ' + current.stage,
    'Owner  ' + PEOPLE[current.owner].name,
    '',
    ...history.flatMap(({ event: e }) => [
      'Revision ' + e.revision + ' · ' + new Date(e.time).toISOString() + ' · ' + e.actor,
      e.title,
      e.memo,
      ...e.changes,
      'Recommendation at this step  ' + e.recommendation,
      'SHA-256  ' + e.digest,
      '',
    ]),
    'See history.json for every state, role, document reference and linked digest.',
    'The original emails include their attachments. Starting examples may include staged human actions.',
    'No emails were delivered. No insurance coverage was issued.',
  ].join('\n')
}

type IndexRow = { key: string; label?: string; value: string; detail: string; links?: string[] }

/** Index the reading copy by position. Filenames, cell text and email data never become element IDs. */
function sourceRows(f: DocumentFile): IndexRow[] {
  const sheet = f.sheet
  if (!sheet || f.type === 'pdf')
    return Object.entries(f.marks).map(([key, m]) => ({
      key,
      label: m.typedLabel,
      value: m.text,
      detail: [
        'p. ' + m.page,
        m.disagreement
          ? 'Conflicting values · ' + m.disagreement.first + ' and ' + m.disagreement.second
          : '',
        ...(f.concerns?.filter((c) => c.field === key).map((c) => c.detail) ?? []),
      ]
        .filter(Boolean)
        .join(' · '),
    }))
  const sites = new Map(sheet.sites.map((site) => [site.cell, site.address]))
  const rows: IndexRow[] = sheet.rows
    .flat()
    .filter((c) => c.value || c.formula || sites.has(c.r))
    .map((c) => ({
      key: c.r,
      value: c.value,
      label: sites.get(c.r),
      detail: c.formula ? 'Formula · ' + c.formula : '',
    }))
  if (sheet.totalRef.includes(':') && !rows.some((c) => c.key === sheet.totalRef)) {
    rows.unshift({
      key: sheet.totalRef,
      value: 'Location values',
      detail:
        'Check the source cells against the verified total. The amounts below are in the original units.',
      links: sheet.sites.map((site) => site.cell),
    })
  }
  return rows
}

function messageRows(m: Message) {
  return [m.subject, ...m.body.split(/\r?\n/)].map((text, i) => ({
    key: 'M' + m.number + '.' + (i || 'S'),
    text,
  }))
}

function target(base: string, rows: { key: string }[], key: string) {
  const index = rows.findIndex((r) => r.key === key)
  return index < 0 ? base : base + '-row' + index
}

/** Portable, script-free reading copy. Link targets are generated from indexes only.
 * No remote content, untrusted filenames as paths, or extracted active attachments. */
export function auditPage(history: Snapshot[]) {
  const { state: s, event } = history.at(-1)!
  const v = s.verification,
    b = v?.brief
  const d = hasPolicyRecord(s) ? s.decisions.at(-1) : undefined
  const outbound = brokerLog(s)
  const attachmentRows = s.files.map(sourceRows)
  const mailRows = s.messages.map(messageRows)
  const cite = ({ source: r, text }: Citation) => {
    const idx = s.files.findIndex((f) => f.id === r.file)
    const file = s.files[idx]
    const message = s.messages.findIndex((m) => 'mail-' + m.number === r.file)
    const location = file
      ? 'M' +
        file.mail +
        ' · ' +
        file.name +
        ' · ' +
        (file.sheet && file.type !== 'pdf'
          ? file.sheet.title + '!' + r.field
          : 'p. ' + (file.marks[r.field]?.page ?? '?') + ' · ' + r.field)
      : r.field
    const href = file
      ? target('file' + idx, attachmentRows[idx], r.field)
      : message >= 0
        ? target('mail' + message, mailRows[message], r.field)
        : 'evidence'
    return `<div>${esc(text)}<small><a href="#${href}">${esc(location)}</a></small></div>`
  }
  const locate = (r: Source) => cite({ text: '', source: r })
  const table = (rows: FactRow[]) =>
    rows.length
      ? `<table>${rows.map((r) => `<tr><th>${esc(r.label)}</th><td>${r.values.map(cite).join('')}</td></tr>`).join('')}</table>`
      : ''
  const part = (name: string, html: string) => (html ? `<h3>${name}</h3>${html}` : '')
  const proof = b
    ? table([
        { label: 'Total insured value', values: b.total },
        { label: 'Broker instruction', values: [b.email] },
        ...b.sites,
        ...b.losses,
        ...b.profile,
      ]) + part('Changes and supporting statements', table(b.changes))
    : ''
  const outcome = d
    ? d.action === 'quote'
      ? 'Approved to prepare a quote'
      : 'Declined'
    : 'No current final decision'
  const trail = history
    .map(({ state, event: e }) => {
      const t = e.transfer
      const reviewed =
        t && (t.kind === 'refer' || t.kind === 'decision') ? state.decisions.at(-1)?.cited : undefined
      const invalidated =
        !!t &&
        t.destination === 'policy' &&
        t.kind !== 'withdraw' &&
        history.some((x) => x.event.revision > e.revision && x.event.transfer?.kind === 'withdraw')
      return `<article id="r${state.rev}"><small>Revision ${state.rev} · ${when(e.time)} · ${esc(e.actor)}${e.staged ? ' · Staged example' : ''}</small>
<h3>${esc(e.title)}${invalidated ? ' <mark>Withdrawn later</mark>' : ''}</h3><p>${esc(e.memo)}</p>
${reviewed ? part('Evidence cited at this step', table(reviewed)) : ''}
${e.changes.length ? '<ul>' + e.changes.map((c) => '<li>' + esc(c) + '</li>').join('') + '</ul>' : ''}
<small>At this point · ${esc(e.guide)} · ${esc(e.recommendation)}</small>
${t ? `<aside>${esc(actions[t.kind])} · ${esc(t.reference)}${t.replaces ? ' · supersedes ' + esc(t.replaces) : ''}<small>Payload SHA-256 <code>${esc(t.sha256)}</code></small></aside>` : ''}</article>`
    })
    .join('')
  const back = '<a class="back" href="#decision">Back to current review ↑</a>'
  const originals = s.messages
    .map(
      (
        m,
        i,
      ) => `<article id="mail${i}"><small>M${m.number} · ${esc(m.sender)} · <a href="evidence/M${m.number}.eml" download>Original email &amp; attachments</a></small>
${mailRows[i]
  .map((r, n) => {
    const tag = n ? 'div' : 'h3'
    return `<${tag} class="line" id="mail${i}-row${n}"><small>${r.key}</small>${esc(r.text)}</${tag}>`
  })
  .join('')}
<small>Reading · ${esc(m.reading.method)} · ${esc(m.reading.explanation)}</small>
<small>SHA-256 <code>${esc(m.hash)}</code></small>${back}</article>`,
    )
    .join('')
  const files = s.files
    .map((f, i) => {
      const rows = attachmentRows[i]
      const messageIndex = s.messages.findIndex((m) => m.number === f.mail)
      const context =
        'M' + f.mail + ' · ' + f.name + ' · ' + (s.retired.includes(f.id) ? 'Superseded' : 'On file')
      const entries = rows
        .map((r, n) => {
          const related = r.links
            ?.map((key) => `<a href="#${target('file' + i, rows, key)}">${esc(key)}</a>`)
            .join('')
          return `<tr id="file${i}-row${n}"><th scope="row">${esc(r.key)}${r.label ? '<small>' + esc(r.label) + '</small>' : ''}</th>
<td>${esc(r.value)}${related ? '<div class="refs">' + related + '</div>' : ''}<small>${esc(r.detail)}</small><small>${esc(context)}</small></td></tr>`
        })
        .join('')
      return `<article id="file${i}"><small>M${f.mail} · ${s.retired.includes(f.id) ? 'Superseded' : 'On file'} · ${esc(f.kind)}</small><h3>${esc(f.name)}</h3>
<small>SHA-256 <code>${esc(f.id)}</code></small>
${f.scan ? `<p>Local OCR · checked by ${esc(PEOPLE[f.scan.by].name)} · ${esc(new Date(f.scan.time).toISOString())} · ${esc(f.scan.engine)}. Inspect the original PDF for the source of each value.</p>` : ''}
${
  f.scan?.keyedCurrency
    ? `<p>Currency check · ${f.scan.rows
        .filter((r) => r.closer)
        .map(
          (r) =>
            esc(r.text) +
            ' (' +
            esc(r.confidence) +
            '/100) → ' +
            esc(r.closer?.text) +
            ' (' +
            esc(r.closer?.confidence) +
            '/100)',
        )
        .join(' · ')} · assistant entered ${esc(f.scan.keyedCurrency)} from the original page.</p>`
    : ''
}
${f.sheet ? `<p>${esc(f.sheet.title)} · source amounts × ${f.sheet.factor} to USD</p>` : ''}
${entries ? '<table><caption>' + esc(f.type === 'xlsx' ? 'Source cells · ' + f.sheet?.title : 'Source fields by page') + '</caption>' + entries + '</table>' : '<p>No indexed fields. Check the original file.</p>'}
${messageIndex >= 0 ? `<a href="#mail${messageIndex}">Open message ${f.mail}</a> · ` : ''}${back}
</article>`
    })
    .join('')
  const problems = [...s.analysis.problems, ...s.analysis.exceptions]
  const first = outbound[0]
  const c = serviceClock(s, s.updated)
  const service =
    s.firstComplete === undefined
      ? ''
      : '<aside><b>Service at this revision</b><br>' +
        (c.start == null
          ? 'Intake checks are still open.'
          : (c.cohort === 'arrival' ? 'Complete on arrival' : 'Cleared after intake') +
            ' · <a href="#mail' +
            ((c.mail ?? 1) - 1) +
            '">M' +
            c.mail +
            '</a> received ' +
            when(c.start) +
            ' · <a href="#r' +
            c.readyRev +
            '">checked in revision ' +
            c.readyRev +
            '</a>.' +
            (c.answer !== null
              ? '<br>Decision reply · ' +
                when(c.answer) +
                ' · ' +
                (c.result === 'sameDay' ? 'Same Eastern date' : 'Later Eastern date') +
                '.'
              : '<br>No approved decision reply at this revision.')) +
        '<small>Information requests and internal referrals do not count. Calendar dates use Eastern time.</small></aside>'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${esc(s.id)} · Review file</title><style>${styles}</style></head>
<body><header id="top"><div class="k">Tarnfield Commercial &nbsp; / &nbsp; Case review &nbsp; / &nbsp; ${esc(s.id)} · R${s.rev}</div>
<h1>${esc(s.analysis.insured)}</h1>
<dl><div><dt>Current status</dt><dd>${esc(status(s).label)}</dd></div><div><dt>Confirmed value</dt><dd>${usd(v?.value)}</dd></div><div><dt>Owner</dt><dd>${esc(PEOPLE[s.owner].name)}</dd></div></dl>
<nav><a href="#decision">Current review</a><a href="#history">History</a><a href="#broker">Broker contact</a><a href="#evidence">Source material</a></nav></header>
<section id="decision"><h2>${outcome}</h2>
${!v && s.decisions.some((x) => x.receipt) ? '<aside class="warn">Earlier approval or decline withdrawn. No current policy record may be used.</aside>' : ''}
${d ? `<p>${esc(d.receipt)} · ${esc(PEOPLE[d.by].name)} · ${when(d.time)}</p><blockquote>${esc(d.reason)}</blockquote>${d.exceptionApproval ? '<p>Exception approval · ' + esc(d.exceptionApproval) + '</p>' : ''}${pendingNotice(s) ? '<aside class="warn">The decision response still needs approval.</aside>' : ''}` : ''}
${d?.cited ? part('Cited by ' + esc(PEOPLE[d.by].name), table(d.cited)) : ''}
<p>Guidance · ${esc(s.analysis.recommendation)}</p><small>${esc(s.analysis.guide)} · Review as of ${esc(GUIDE.asOf)}</small>
${problems.map((p) => `<article><b>${esc(p.title)}</b><p>${esc(p.detail)}</p>${p.refs.map(locate).join('')}</article>`).join('')}
${v ? `<aside>Verified by ${esc(PEOPLE[v.by].name)} · ${when(v.time)}<br>${esc(v.note)}</aside>` : ''}
${proof}</section>
${
  s.research
    ? `<section id="reader"><h2>AI evidence kept by ${esc(PEOPLE[s.research.by].name)}</h2><small>${esc(modelName)} · revision ${s.research.journal.revision} · ${when(s.research.savedAt)}</small>
<p>${esc(s.research.journal.question || 'Automatic review')} · Browser ranking supplied by the reviewer. Check the original material before relying on a passage.</p>
${pinned(s)
  .map(
    (p) =>
      `<article><b>${esc(p.title)}</b><blockquote>${esc(p.text)}</blockquote>${locate(p.source)}</article>`,
  )
  .join('')}
<small>Model SHA-256 <code>${esc(s.research.journal.weights)}</code></small></section>`
    : ''
}
<section id="history"><h2>Review and decisions</h2>${trail}</section>
<section id="broker"><h2>Broker contact</h2><p>${first ? 'First approved message · ' + esc(first.sentAt) : 'No approved outbound messages.'} All delivery is simulated.</p>${service}
${outbound.map((x) => `<article><small>${esc(x.id)} · ${esc(x.approvedBy)} to ${esc(x.to)} · ${esc(x.sentAt)}</small><h3>${esc(x.subject)}</h3><p>${esc(x.body)}</p></article>`).join('')}</section>
<section id="evidence"><h2>Original correspondence</h2>${originals}</section>
<section><h2>Attachment index</h2><p>These are the fields read from each attachment. Open the original email above for the full file.</p>${files}</section>
<footer><p>Fictional training case. No email was sent and no coverage was issued. Times are UTC. The local verifier checks the evidence, journal and transfer copies. It cannot certify a person’s identity.</p>
<p>Final SHA-256 <code>${esc(event.digest)}</code></p><a href="#top">Back to case</a></footer></body></html>`
}
