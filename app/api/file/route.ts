import { strToU8, zipSync } from 'fflate'
import { GUIDE, PEOPLE, DeskError, requireThat } from '../../../domain/model'
import { route, attachment, download, response, verifyMail } from '../../../server/http'
import { auditPage, auditText } from '../../../domain/audit'
import { hasPolicyRecord, policyRecord } from '../../../domain/policy'

export const dynamic = 'force-dynamic'
const jsonBytes = (value: unknown) => strToU8(JSON.stringify(value, null, 2))
export function GET(req: Request) {
  return route(req, async (db) => {
    const q = new URL(req.url).searchParams
    const id = q.get('id')
    requireThat(id && id.length < 60, 'Choose a case.')
    const history = await db.history(id)
    const current = history.at(-1)!.state
    if (q.has('rev'))
      requireThat(
        String(current.rev) === q.get('rev'),
        'This case changed. Refresh before opening the record.',
        409,
      )
    const bundles = q.has('policy') || q.has('audit') || q.has('transfers')
    if (bundles) await verifyMail(db, current)
    const transfers = bundles ? await db.deliveries(history) : []
    if (q.has('transfers'))
      return q.get('transfers') === 'view'
        ? response({ transfers, revision: current.rev, digest: history.at(-1)!.event.digest })
        : download(jsonBytes(transfers), id + '-transfers.json', 'application/json')
    if (q.has('policy')) {
      const record = policyRecord(current)
      return download(jsonBytes(record), record.reference + '.json', 'application/json')
    }
    if (q.has('audit')) {
      const run = {
        format: 'tarnfield.audit.v2',
        caseId: id,
        fictional: true,
        guide: GUIDE,
        people: PEOPLE,
        history,
      }
      if (q.get('audit') === 'status') {
        return response({
          verified: history.length,
          transfers: transfers.length,
          emails: current.messages.length,
          digest: history.at(-1)!.event.digest,
        })
      }
      if (q.get('audit') !== 'zip') return download(jsonBytes(run), id + '-history.json', 'application/json')
      const files: Record<string, Uint8Array> = {
        'case.html': strToU8(auditPage(history)),
        'transfers.json': jsonBytes(transfers),
      }
      let size = 0
      for (const m of current.messages) {
        files['evidence/M' + m.number + '.eml'] = await db.original(m)
        size += files['evidence/M' + m.number + '.eml'].byteLength
        requireThat(size <= 12_000_000, 'Large archive. Download history JSON and individual emails instead.')
      }
      if (current.verification?.brief) files['decision-brief.json'] = jsonBytes(current.verification.brief)
      files['case.txt'] = strToU8(auditText(history))
      files['history.json'] = jsonBytes(run)
      if (hasPolicyRecord(current)) files['policy-record.json'] = jsonBytes(policyRecord(current))
      return download(zipSync(files, { level: 0 }), id + '-audit.zip', 'application/zip')
    }
    if (q.has('mail')) {
      const m = current.messages.find((t) => t.number === Number(q.get('mail')))
      requireThat(m, 'Message unavailable.', 404)
      return download(await db.original(m), id + '-M' + m.number + '.eml', 'message/rfc822')
    }
    if (q.has('file')) {
      const doc = current.files.find((f) => f.id === q.get('file'))
      requireThat(doc, 'Document unavailable.', 404)
      const bytes = await attachment(db, current, doc)
      return download(
        bytes,
        doc.name,
        doc.type === 'pdf'
          ? 'application/pdf'
          : doc.type === 'xlsx'
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'application/octet-stream',
      )
    }
    throw new DeskError('Choose a message or attachment.')
  })
}
