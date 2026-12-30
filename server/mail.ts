import PostalMime from 'postal-mime'
import { readPDF } from './pdf'
import { readWorkbook } from './workbook'
import { readScope, type ModelPort } from './language'
import {
  type DocumentFile,
  type Message,
  type Submission,
  DeskError,
  requireThat,
  sha,
  bufTo64,
} from '../domain/model'
export const MAX_MAIL = 3_000_000
export const MAX_FILES = 8
const clean = (s: string) =>
  s
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .slice(0, 140)
    .trim()

export async function unpack(raw: Uint8Array) {
  requireThat(raw.length > 8 && raw.length <= MAX_MAIL, 'Email must be a complete .eml file up to 3 MB.')
  try {
    const mail = await PostalMime.parse(raw, {
      maxPartCount: 24,
      maxNestingDepth: 6,
      maxHeadersSize: 32_768,
      maxRfc822NestingDepth: 1,
    })
    requireThat(
      mail.from?.address && mail.headers.filter((h) => h.key === 'from').length === 1,
      'One broker address is required.',
    )
    for (const k of ['subject', 'in-reply-to', 'message-id']) {
      requireThat(
        mail.headers.filter((h) => h.key === k).length <= 1,
        'Duplicate mail headers need manual linking.',
      )
    }
    requireThat(
      (mail.text || '').length <= 16000 && (mail.subject || '').length <= 270,
      'Email exceeds the supported size. Split the long thread without removing evidence.',
    )
    requireThat(mail.attachments.length <= MAX_FILES, 'Use at most eight attachments per message.')
    return mail
  } catch (e) {
    if (e instanceof DeskError) throw e
    throw new DeskError(
      'Cannot read this email. Use a standard .eml with plain text and PDF or XLSX attachments.',
    )
  }
}
export function contents(body: Uint8Array | ArrayBuffer | string) {
  if (typeof body === 'string') throw new DeskError('Unexpected encoding.')
  return new Uint8Array(body)
}
async function extractFile(
  raw: Uint8Array,
  name: string,
  mail: number,
  index: number,
  id: string,
): Promise<DocumentFile> {
  const type = name.toLowerCase().endsWith('.pdf')
    ? 'pdf'
    : name.toLowerCase().endsWith('.xlsx')
      ? 'xlsx'
      : 'other'
  const doc: DocumentFile = {
    id,
    name,
    size: raw.length,
    type,
    mail,
    index,
    kind: 'unsupported',
    insured: '',
    problems: [],
    marks: {},
  }
  try {
    requireThat(raw.length > 0 && raw.length <= 1_900_000, 'Attachment exceeds the size limit or is empty.')
    if (type === 'pdf') await readPDF(raw, doc)
    else if (type === 'xlsx') readWorkbook(raw, doc)
    else doc.problems.push('Unsupported attachment format. Request a text PDF or XLSX file.')
  } catch (e) {
    doc.kind = 'unsupported'
    doc.problems = [
      e instanceof DeskError
        ? e.message
        : 'Cannot verify this file. It may be encrypted, damaged or in an unfamiliar layout.',
    ]
    delete doc.sheet
    delete doc.application
    delete doc.history
  }
  return doc
}
export async function readMail(raw: Uint8Array, existing?: Submission, sample?: string, port?: ModelPort) {
  const hash = await sha(raw)
  const mail = await unpack(raw)
  const previous = existing?.messages ?? []
  const id = mail.messageId?.trim() || 'sha-' + hash
  requireThat(id.length <= 250, 'Message ID too long.')
  if (previous.some((m) => m.hash === hash))
    throw new DeskError('This exact email is already in the file. Nothing changed.', 409)
  if (previous.some((m) => m.id === id))
    throw new DeskError('A changed message reused an earlier ID. Verify the source before continuing.', 409)
  const sender = mail.from!.address!.trim().toLowerCase()
  requireThat(
    /^[^@\s]+@[\w.-]+\.example$/i.test(sender),
    'Only fictional broker mail from a .example address is accepted.',
  )
  if (previous.length) {
    requireThat(previous.length < 14, 'The demo supports up to 14 messages per file.')
    requireThat(
      mail.inReplyTo === previous.at(-1)?.id && sender === previous[0].sender,
      'This sender or reply does not match the latest email. Check the thread before linking it.',
    )
  } else requireThat(!mail.inReplyTo, 'This is a reply. Open the existing submission and add it there.')
  const number = previous.length + 1,
    documents: DocumentFile[] = []
  const bare = {
    id,
    hash,
    number,
    sample,
    at: mail.date || '',
    from: clean(mail.from?.name || sender.split('@')[0]),
    sender,
    subject: mail.subject?.trim() || '(No subject)',
    body: mail.text?.trim() || '',
    parent: mail.inReplyTo,
  }
  const seen = new Set(existing?.files.map((f) => f.id))
  for (const [i, attachment] of mail.attachments.entries()) {
    const bytes = contents(attachment.content),
      digest = await sha(bytes)
    if (seen.has(digest)) continue
    seen.add(digest)
    const name = clean(attachment.filename || 'Unnamed attachment').replace(/[\\/]/g, '_')
    documents.push(await extractFile(bytes, name, number, i, digest))
  }
  requireThat(seen.size <= 35, 'The file is too large for this demo.')
  const siteFile =
    documents.find((d) => d.sheet) ??
    existing?.files.findLast((f) => f.sheet && !existing.retired.includes(f.id))
  const reading = await readScope([...previous, bare], siteFile?.sheet?.sites || [], port)
  const message: Message = { ...bare, reading }
  return { message, documents }
}

export type FilePart = { filename: string; bytes: Uint8Array }
function mime64(bytes: Uint8Array) {
  return (
    bufTo64(bytes)
      .match(/.{1,76}/g)
      ?.join('\r\n') || ''
  )
}
export function makeMail(
  body: string,
  subject: string,
  from: string,
  attachments: FilePart[],
  prior?: Message,
  ident?: string,
) {
  const text = body.trim(),
    sender = prior?.sender || from.trim().toLowerCase()
  requireThat(
    /^[\w.+-]{1,64}@[\w-]{1,60}(?:\.[\w-]{1,35})*\.example$/i.test(sender),
    'Use a fictional broker ending in .example.',
  )
  requireThat(
    text.length > 0 && text.length <= 9000 && subject.trim().length > 0 && subject.length <= 200,
    'Include a short subject and a broker message.',
  )
  requireThat(!prior || !/[\r\n]/.test(prior.id), 'Unusable parent.')
  requireThat(attachments.length <= MAX_FILES, 'Use at most eight attachments.')
  const nonce = ident ?? crypto.randomUUID(),
    boundary = 'tf_' + nonce
  const headers = [
    'From: ' + sender,
    'To: intake@tarnfield.example',
    'Subject: =?UTF-8?B?' + bufTo64(new TextEncoder().encode(subject.trim())) + '?=',
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + nonce + '@tarnfield.example>',
    ...(prior ? ['In-Reply-To: ' + prior.id] : []),
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    mime64(new TextEncoder().encode(text)),
  ]
  for (const item of attachments) {
    const name = item.filename.replace(/[^\w .()\-]/g, '_').slice(0, 100)
    requireThat(/\.(pdf|xlsx)$/i.test(name), 'Choose PDF or XLSX files.')
    headers.push(
      '--' + boundary,
      'Content-Type: application/' +
        (name.toLowerCase().endsWith('.pdf')
          ? 'pdf'
          : 'vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
      'Content-Disposition: attachment; filename="' + name + '"',
      'Content-Transfer-Encoding: base64',
      '',
      mime64(item.bytes),
    )
  }
  const bytes = new TextEncoder().encode([...headers, '--' + boundary + '--', ''].join('\r\n'))
  requireThat(bytes.length <= MAX_MAIL, 'The complete email exceeds the 3 MB limit.')
  return bytes
}
