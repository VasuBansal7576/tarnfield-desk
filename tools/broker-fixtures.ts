/** Build supplemental, linked EML examples without network access.
 * Re-run explicitly with npm run examples. The demo reads the resulting bytes. */
import { readFileSync, writeFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { contents, makeMail, unpack, type FilePart } from '../server/mail'
import { type Message } from '../domain/model'
import { pdf } from '../domain/fiction'
const load = (key: string) => readFileSync('public/samples/' + key + '.eml')
const original = await unpack(load('T02'))
const revisedPDF = await pdf(
  'Commercial insurance application',
  'Quarry Lane Goods',
  [
    ['Coverage requested', 'Property and general liability'],
    ['Proposed effective date', '2027-01-15'],
    ['Business activity', 'Wholesale trade'],
    ['Total insured value (USD)', '$10,500,000'],
    ['General liability limit (USD)', '$2,000,000'],
    ['Broker', 'North Quay Brokerage'],
  ],
  'NORTH QUAY    /    REVISION 2',
)
const book = unzipSync(contents(original.attachments.find((f) => f.filename === 'locations.xlsx')!.content))
const path = 'xl/worksheets/sheet1.xml'
book[path] = strToU8(
  strFromU8(book[path]).replace('Edition 1', 'Edition 2').replace('<v>6250000</v>', '<v>6750000</v>'),
)
const revisedSheet = zipSync(book, { mtime: new Date(2026, 11, 30, 12) })
const form = { filename: 'application.pdf', bytes: revisedPDF }
const schedule = { filename: 'locations.xlsx', bytes: revisedSheet }
async function save(key: string, prev: string, body: string, hour: number, files: FilePart[] = []) {
  const last = await unpack(load(prev))
  const parent = { id: last.messageId, sender: original.from!.address! } as Message
  const source = makeMail(body, 'Re: ' + original.subject, '', files, parent, 'nq-' + key.toLowerCase())
  const email = Buffer.from(source)
    .toString()
    .replace(/^Date: .+$/m, 'Date: Wed, 30 Dec 2026 ' + hour + ':10:00 -0500')
    .replace(/^From: .+$/m, 'From: Leah Reed <leah@northquay.example>')
  writeFileSync('public/samples/' + key + '.eml', email)
}
await save(
  'T02C',
  'T02',
  'Please use $6,750,000 for 42 Loom Way. The attached schedule still says $6,250,000.\nWe just received a revised appraisal. Nothing else changes.\n\nLeah Reed',
  11,
)
await save(
  'T02S',
  'T02C',
  'The corrected location schedule is attached. The signed application will follow.\n\nLeah Reed',
  12,
  [schedule],
)
await save(
  'T02A',
  'T02S',
  'Here is the revised application. Please quote the property as filed in the two corrected forms.\n\nLeah Reed',
  13,
  [form],
)
await save(
  'T02D',
  'T02C',
  'The corrected application and schedule are attached. Please use both revised copies.\nThe claims history is unchanged.\n\nLeah Reed',
  13,
  [form, schedule],
)
await save('T02P', 'T02', 'Please wait for my written go-ahead before you issue a quote.\n\nLeah Reed', 11)
await save('T02N', 'T02P', 'The claims history is current. That is the only update today.\n\nLeah Reed', 12)
await save('T02G', 'T02N', 'Please resume the submission. Both locations remain as filed.\n\nLeah Reed', 13)
await save(
  'T02I',
  'T02P',
  'Please proceed with the payroll audit.\nThe owners are discussing the property package on Friday.\n\nLeah Reed',
  12,
)
await save('T02R', 'T02I', 'Please resume the submission. Both locations remain as filed.\n\nLeah Reed', 13)
