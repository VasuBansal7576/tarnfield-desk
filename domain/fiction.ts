/** Creates ordinary PDF and XLSX bytes in the browser. The server receives only the email. */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { strToU8, zipSync } from 'fflate'
import { bufTo64, usd, REVIEW_DATE } from './model'

export type Scenario = {
  insured: string
  email: string
  app: number
  dayton: number
  akron: number
  state: string
  building: string
  activity: string
  age: number
  years: number
  loss: boolean
  instructions: string
}
export const standard: Scenario = {
  insured: 'Sparrow Ridge Supply',
  email: 'alice@cedarbrook.example',
  app: 10000000,
  dayton: 6500000,
  akron: 3500000,
  state: 'OH',
  building: 'Steel',
  activity: 'Wholesale trade',
  age: 30,
  years: 5,
  loss: true,
  instructions: 'Please review the property and liability submission. Use the schedule as filed.',
}
type Field = [string, string]
export async function pdf(title: string, insured: string, fields: Field[], agency = 'CEDARBROOK') {
  const doc = await PDFDocument.create()
  doc.setCreationDate(new Date(REVIEW_DATE + 'T12:00:00Z'))
  doc.setModificationDate(new Date(REVIEW_DATE + 'T12:00:00Z'))
  const page = doc.addPage([612, 792])
  const font = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const ink = rgb(0.07, 0.14, 0.24),
    gray = rgb(0.29, 0.38, 0.47),
    light = rgb(0.83, 0.86, 0.9)
  const put = (t: string, x: number, y: number, size: number, weight = false, color = ink) => {
    const face = weight ? bold : font
    page.drawText(t, {
      x,
      y,
      size: Math.min(size, (560 - x) / face.widthOfTextAtSize(t, 1)),
      font: face,
      color,
    })
  }
  const rule = (y: number) =>
    page.drawLine({ start: { x: 48, y }, end: { x: 564, y }, thickness: 1, color: light })
  page.drawRectangle({ x: 0, y: 785, width: 612, height: 7, color: rgb(0.15, 0.41, 0.82) })
  put(agency + '    /    COMMERCIAL LINES', 48, 730, 11, true, gray)
  put(title, 48, 670, 24, true)
  put(insured, 48, 638, 16)
  fields.forEach(([label, value], i) => {
    const y = 568 - i * 47
    rule(y + 28)
    put(label, 48, y, 11, false, gray)
    if (value) put(value, 295, y, 12, true)
  })
  rule(62)
  put('Fictional broker document   /   For demonstration only', 48, 40, 9, false, gray)
  return doc.save()
}
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
function encode(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
function spreadsheet(x: Scenario) {
  const city =
    x.state === 'OH' ? 'Akron' : x.state === 'IN' ? 'Fort Wayne' : x.state === 'PA' ? 'Erie' : 'Peoria'
  const matrix = [
    [x.insured + ' / Property schedule'],
    ['Cedarbrook / USD / Locations as of ' + REVIEW_DATE],
    [],
    [],
    ['Site', 'Street and city', 'State', 'Construction', 'Insured value'],
    ['A', '45 Market St, Dayton', 'OH', 'Masonry', x.dayton],
    ['B', '60 Stone Way, ' + city, x.state, x.building, x.akron],
    ['', 'Total across sites', '', '', x.akron + x.dayton],
    [],
    [],
    ['Synthetic document for demonstration only'],
  ]
  const content = matrix
    .map((row, i) => {
      const cells = row
        .map((v, j) => {
          const ref = String.fromCharCode(j + 65) + (i + 1)
          return typeof v === 'number'
            ? `<c r="${ref}"><v>${v}</v></c>`
            : `<c r="${ref}" t="inlineStr"><is><t>${encode(v)}</t></is></c>`
        })
        .join('')
      return `<row r="${i + 1}">${cells}</row>`
    })
    .join('')
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
  const file = (s: string) => strToU8(header + s)
  return zipSync(
    {
      '[Content_Types].xml': file(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      ),
      '_rels/.rels': file(
        `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
      'xl/workbook.xml': file(
        `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Locations" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      'xl/_rels/workbook.xml.rels': file(
        `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      'xl/worksheets/sheet1.xml': file(
        `<worksheet xmlns="${main}"><cols><col min="1" max="1" width="12" customWidth="1"/><col min="2" max="2" width="36" customWidth="1"/><col min="3" max="5" width="24" customWidth="1"/></cols><sheetData>${content}</sheetData></worksheet>`,
      ),
    },
    { mtime: new Date(REVIEW_DATE + 'T12:00:00') },
  )
}
export async function generate(x: Scenario) {
  if (!/^[\w .,'&()-]{3,55}$/.test(x.insured.trim()))
    throw Error('Use 3–55 plain English characters for the fictional insured name.')
  if (![x.app, x.dayton, x.akron].every((n) => Number.isSafeInteger(n) && n > 0 && n < 1_000_000_000))
    throw Error('Use positive whole-dollar figures below $1 billion.')
  if (
    !Number.isInteger(x.age) ||
    x.age < 0 ||
    x.age > 365 ||
    !Number.isInteger(x.years) ||
    x.years < 1 ||
    x.years > 10
  )
    throw Error('Use 1–10 years of history and a report age of 0–365 days.')
  const end = new Date(Date.parse(REVIEW_DATE) - x.age * 86400000)
  const start = new Date(end)
  start.setUTCFullYear(end.getUTCFullYear() - x.years)
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const a = await pdf('Commercial insurance application', x.insured, [
    ['Coverage requested', 'Property and general liability'],
    ['Proposed effective date', '2027-02-01'],
    ['Business activity', x.activity],
    ['Total insured value (USD)', usd(x.app)],
    ['General liability limit (USD)', '$2,000,000'],
    ['Broker', 'Cedarbrook Brokerage'],
  ])
  const files = [
    { name: 'application.pdf', data: bufTo64(a) },
    { name: 'locations.xlsx', data: bufTo64(spreadsheet(x)) },
  ]
  if (x.loss) {
    const h = await pdf('Claims history', x.insured, [
      ['Coverage', 'Property and GL'],
      ['Issued on', iso(end)],
      ['Loss history from', iso(start)],
      ['Valued through', iso(end)],
      ['Number of claims', '0'],
      ['Paid claims (USD)', '$0'],
      ['Open reserves (USD)', '$0'],
    ])
    files.push({ name: 'loss-run.pdf', data: bufTo64(h) })
  }
  return { body: x.instructions, subject: 'Commercial submission | ' + x.insured, sender: x.email, files }
}
