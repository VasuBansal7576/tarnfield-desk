import { strToU8, zipSync } from 'fflate'
import { GUIDE, PEOPLE, DeskError, requireThat, usd } from '../../../domain/model'
import { route, attachment, download, response, verifyMail } from '../../../server/http'
import { policyRecord } from '../../../domain/policy'

export const dynamic = 'force-dynamic'
const jsonBytes = (value: unknown) => strToU8(JSON.stringify(value, null, 2))
export function GET(req: Request) {
  return route(req, async (db) => {
    const q = new URL(req.url).searchParams
    const id = q.get('id')
    requireThat(id && id.length < 60, 'Choose a case.')
    const history = await db.history(id)
    const current = history.at(-1)!.state
    if (q.has('policy')) {
      await verifyMail(db, current)
      const record = policyRecord(current)
      return download(jsonBytes(record), record.reference + '.json', 'application/json')
    }
    if (q.has('audit')) {
      await verifyMail(db, current)
      const run = {
        format: 'tarnfield.audit.v1',
        caseId: id,
        fictional: true,
        guide: GUIDE,
        people: PEOPLE,
        history,
      }
      if (q.get('audit') === 'status') {
        return response({
          verified: history.length,
          emails: current.messages.length,
          digest: history.at(-1)!.event.digest,
        })
      }
      if (q.get('audit') !== 'zip') return download(jsonBytes(run), id + '-history.json', 'application/json')
      const files: Record<string, Uint8Array> = {}
      let size = 0
      for (const m of current.messages) {
        files['evidence/M' + m.number + '.eml'] = await db.original(m)
        size += files['evidence/M' + m.number + '.eml'].byteLength
        requireThat(size <= 12_000_000, 'Large archive. Download history JSON and individual emails instead.')
      }
      const summary = [
        id + '  |  ' + current.analysis.insured,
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
      ]
      files['case.txt'] = strToU8(summary.join('\n'))
      files['history.json'] = jsonBytes(run)
      if (current.decisions.at(-1)?.receipt) files['policy-record.json'] = jsonBytes(policyRecord(current))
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
