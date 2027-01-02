import { fuzzyCurrency } from './scan'
import type { Page } from 'tesseract.js'
import type { ScanRow } from './model'

// Pass the original line boxes through unchanged other than normalizing
// coordinates to page fractions. No rewriting fuzzy digits or labels.
export function normalizedRows(data: Page, page: number, size: { width: number; height: number }) {
  const rows: ScanRow[] = []
  for (const block of data.blocks ?? [])
    for (const p of block.paragraphs)
      for (const l of p.lines) {
        const { x0, y0, x1, y1 } = l.bbox
        rows.push({
          text: l.text.trim().replace(/\s+/g, ' '),
          page,
          x: x0 / size.width,
          y: y0 / size.height,
          w: (x1 - x0) / size.width,
          h: (y1 - y0) / size.height,
          confidence: Math.floor(l.confidence),
        })
      }
  return rows
}
export const closeScale = 3
export function closerRegion(rows: ScanRow[], height: number) {
  const options = rows.filter(fuzzyCurrency)
  if (options.length !== 1) return
  const row = options[0]
  const top = Math.max(0, Math.round((row.y - 0.014) * height))
  return { row, top, height: Math.round((row.h + 0.028) * height) }
}
export function keepCloserReading(row: ScanRow, data: Page) {
  const text = data.text.trim().replace(/\s+/g, ' ')
  if (text && text.length <= 100) row.closer = { text, confidence: Math.floor(data.confidence) }
}
