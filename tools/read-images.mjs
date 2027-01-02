/** Exercise the same English OCR and rasterization on local synthetic documents only. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { createWorker, OEM, PSM } from 'tesseract.js'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { normalizedRows, closerRegion, closeScale, keepCloserReading } from '../domain/raster.ts'
import { SCALE } from '../domain/scan.ts'
import PostalMime from 'postal-mime'
const output = 'work/scan/'
mkdirSync(output, { recursive: true })
const sources = ['G76-1', 'S01', 'S02']
const worker = await createWorker('eng', OEM.LSTM_ONLY, {
  langPath: resolve('node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
  gzip: true,
  cacheMethod: 'none',
})
await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, user_defined_dpi: '175' })
try {
  for (const key of sources) {
    const { attachments } = await PostalMime.parse(readFileSync('public/samples/' + key + '.eml'))
    const files = []
    console.log(key)
    for (const input of attachments.slice(0, 2)) {
      const bytes = new Uint8Array(input.content)
      const task = getDocument({
        data: bytes.slice(),
        useWasm: false,
        useSystemFonts: true,
        maxImageSize: 8_000_000,
      })
      const pdf = await task.promise
      const rows = []
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        const v = page.getViewport({ scale: SCALE })
        const canvas = createCanvas(Math.ceil(v.width), Math.ceil(v.height))
        await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: v }).promise
        const { data } = await worker.recognize(canvas.toBuffer('image/png'), {}, { blocks: true })
        const lines = normalizedRows(data, i, canvas)
        const zoom = page.getViewport({ scale: closeScale })
        const region = closerRegion(lines, zoom.height)
        if (region) {
          const crop = createCanvas(Math.ceil(zoom.width), region.height)
          await page.render({
            canvas: crop,
            canvasContext: crop.getContext('2d'),
            viewport: zoom,
            transform: [1, 0, 0, 1, 0, -region.top],
          }).promise
          const next = await worker.recognize(crop.toBuffer('image/png'), {}, { blocks: true })
          keepCloserReading(region.row, next.data)
          console.log('Closer', region.row.closer)
        }
        rows.push(...lines)
        for (const row of lines) console.log(row.page, row.confidence, row.text)
        page.cleanup()
      }
      await task.destroy()
      files.push({ id: createHash('sha256').update(bytes).digest('hex'), rows })
    }
    writeFileSync(output + key + '.json', JSON.stringify(files, null, 2) + '\n')
  }
} finally {
  await worker.terminate()
}
