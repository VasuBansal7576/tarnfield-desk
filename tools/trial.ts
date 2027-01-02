/** Keep the answer key out of intake. Run real mail first, keep the exact
 * documents for the exercise and separately check the stamped task key. */
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { unzipSync } from 'fflate'
import { current, sha, type DocumentFile } from '../domain/model'
import { contents, unpack } from '../server/mail'
import { openSubmission } from '../server/workflow'
import rubric from '../tests/fixtures/pilot.json'

const path = 'tests/fixtures/pilot.'
const store = readFileSync(path + 'zip'),
  key = readFileSync(path + 'json')
const inputs = unzipSync(store)
assert.equal(await sha(store), '2977e6e5f54660d002211c56acebbef62f2a8cd7e9825435a5d07666d7d4a278')
assert.equal(await sha(key), '805997f67b8cfd67490a30322bf3ad0c25ef096b6756b971e77f9eadae4107e4')
assert.equal(Object.keys(inputs).length, rubric.length)
inputs['KB-90.eml'] = readFileSync('tests/fixtures/KB-90.eml')
assert.equal(
  await sha(inputs['KB-90.eml']),
  '300da945b301a205d706f7982cea3e788faeecaba57d7c081bfc72c1e597ec13',
)
const exampleKey = {
  id: 'KB-90',
  pair: -1,
  application: 10240000,
  total: 10240000,
  site: 4290000,
  action: 'refer',
  issued: '2026-12-02',
  why: 'The application and the schedule agree at $10,240,000. The claims report covers five years and is current. This value is above $10M. Flag the need for senior authority and let the underwriter make the referral.',
}
let example
mkdirSync('work/trial', { recursive: true })
mkdirSync('work/replay', { recursive: true })

const rows = []
for (const id of Object.keys(inputs)
  .sort()
  .map((f) => f.replace(/\.eml$/, ''))) {
  const bytes = inputs[id + '.eml']
  const { state } = await openSubmission(bytes, id, Date.parse('2026-12-30T14:30:00Z'))
  const message = state.messages[0],
    a = state.analysis
  const application = current(state, 'application')!,
    schedule = current(state, 'schedule')!,
    losses = current(state, 'history')!
  const sheet = schedule.sheet!
  const originals = await unpack(bytes)
  const image = async (file: DocumentFile) => {
    const raw = new Uint8Array(contents(originals.attachments[file.index].content))
    assert.equal(await sha(raw), file.id)
    const task = getDocument({ data: raw, useWasm: false, useSystemFonts: true, maxImageSize: 8000000 })
    const pdf = await task.promise
    assert.equal(pdf.numPages, 1)
    const page = await pdf.getPage(1),
      viewport = page.getViewport({ scale: 2 })
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise
    const packed = canvas.toBuffer('image/png')
    writeFileSync('work/trial/' + id + '-' + file.kind + '.png', packed)
    const selectable = (await page.getTextContent()).items.flatMap((t) =>
      'str' in t && t.str.trim() ? [t.str.trim()] : [],
    )
    page.cleanup()
    await task.destroy()
    return { selectable, source: file.name }
  }
  assert.equal(await sha(contents(originals.attachments[schedule.index].content)), schedule.id)
  const prompt = {
    application: application.application!.value,
    site: sheet.sites[1].amount,
    total: sheet.total,
    issued: losses.history!.issued,
    recommendation: a.recommendation,
    findings: [...a.problems, ...a.exceptions].map((t) => ({
      title: t.title,
      detail: t.detail,
      refs: t.refs,
    })),
    marks: { application: application.marks.value, history: losses.marks.issued },
    cell: sheet.sites[1].cell,
    sum: sheet.totalRef,
    inspection: sheet.sites[1].buildCell,
  }
  const paper = {
    application: await image(application),
    history: await image(losses),
    cells: sheet.rows,
    sheet: sheet.title,
    source: schedule.name,
  }
  const packet = {
    id,
    hash: await sha(bytes),
    name: a.insured,
    subject: message.subject,
    body: message.body,
    sender: message.from,
    paper,
    prompt,
  }
  assert.equal(message.hash, packet.hash)
  assert.ok(
    packet.name &&
      paper.application.selectable.includes(packet.name) &&
      paper.history.selectable.includes(packet.name),
  )
  const expected = id === exampleKey.id ? exampleKey : rubric.find((t) => t.id === id)!
  const flags = [...a.problems, ...a.exceptions].map((p) => p.code)
  const observed =
    ({ conflict: 'reconcile', stale_history: 'history', construction: 'refer' } as Record<string, string>)[
      flags[0]
    ] ??
    (!flags.length
      ? a.minimum === 'underwriter'
        ? 'review'
        : a.minimum === 'senior'
          ? 'refer'
          : 'unknown'
      : 'unknown')
  assert.equal(observed, expected.action, id)
  assert.equal(flags.length, expected.action === 'review' || expected.pair < 0 ? 0 : 1)
  assert.equal(prompt.application, expected.application)
  assert.equal(prompt.issued, expected.issued)
  assert.equal(prompt.total, expected.total)
  assert.equal(prompt.site, expected.site)
  assert.equal(prompt.inspection, 'D6')
  assert.equal(prompt.cell, 'E6')
  assert.equal(prompt.sum, 'E8')
  assert.equal(sheet.sites.length, 3)
  assert.equal(
    sheet.sites.reduce((n, t) => n + t.amount!, 0),
    expected.total,
  )
  assert.ok(paper.application.selectable.includes(application.marks.value.text))
  assert.ok(paper.history.selectable.includes(expected.issued))
  if (expected.pair < 0) example = { ...packet, expected }
  else rows.push({ ...packet, expected })
}
const hash = await sha(
  JSON.stringify([await sha(store), await sha(key), rows.map((r) => [r.id, r.hash, r.prompt])]),
)
writeFileSync('work/replay/trial.json', JSON.stringify({ hash, rows, example }, null, 2) + '\n')
console.log('Review exercise · ' + rows.length + ' verified source packs · no human timing results')
