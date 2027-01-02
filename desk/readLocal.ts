import { runtime } from './runtime'
import { scanCandidates, SCALE } from '../domain/scan'
import { normalizedRows, closerRegion, closeScale, keepCloserReading } from '../domain/raster'
import { requireThat, sha, type ScanInput, type Submission } from '../domain/model'
import { fileURL } from './shared'

/** The scan and English weights stay on this origin. Keep page canvases in this
 * dialog only, and send the proposed rows only after a human accepts all pages. */
export async function readLocal(
  s: Submission,
  signal: AbortSignal,
  progress: (n: number, message: string) => void,
) {
  const originals = scanCandidates(s)
  requireThat(originals.length === 2, 'The scan pair has changed. Check the current documents.')
  signal.throwIfAborted()
  const [lib, { default: T }] = await Promise.all([import('pdfjs-dist'), import('tesseract.js')])
  lib.GlobalWorkerOptions.workerSrc = await runtime.pdfWorker()
  const { language, ...sources } = await runtime.scanner()
  signal.throwIfAborted()
  const worker = await T.createWorker(language, T.OEM.LSTM_ONLY, {
    ...sources,
    workerBlobURL: false,
    cacheMethod: 'none',
    gzip: true,
    errorHandler: () => {},
  })
  let active = true
  const stop = () => {
    if (active) {
      active = false
      void worker.terminate()
    }
  }
  signal.addEventListener('abort', stop, { once: true })
  const files: ScanInput[] = []
  const images = new Map<string, HTMLCanvasElement>()
  try {
    signal.throwIfAborted()
    await worker.setParameters({ tessedit_pageseg_mode: T.PSM.SINGLE_BLOCK, user_defined_dpi: '175' })
    for (const f of originals) {
      const res = await runtime.request(fileURL(s, { file: f.id }), { signal, cache: 'no-store' })
      requireThat(res.ok, 'Cannot open the original attachment.')
      const bytes = new Uint8Array(await res.arrayBuffer())
      requireThat((await sha(bytes)) === f.id, 'The original attachment has changed. Reopen the case.')
      signal.throwIfAborted()
      const pdf = lib.getDocument({
        data: bytes,
        useWasm: false,
        stopAtErrors: true,
        maxImageSize: 8_000_000,
      })
      const file: ScanInput = { id: f.id, rows: [] }
      try {
        const doc = await pdf.promise
        requireThat(doc.numPages === 2, 'Check the number of pages in both original files.')
        for (let i = 1; i <= 2; i++) {
          signal.throwIfAborted()
          progress(images.size, 'Reading ' + f.name + ' · page ' + i)
          const page = await doc.getPage(i)
          const viewport = page.getViewport({ scale: SCALE })
          requireThat(
            viewport.width * viewport.height < 9_000_000,
            'Page too large. Inspect the original manually.',
          )
          const canvas = document.createElement('canvas')
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          canvas.setAttribute('aria-label', f.name + ' original page ' + i)
          await page.render({ canvas, viewport }).promise
          signal.throwIfAborted()
          const { data } = await worker.recognize(canvas, {}, { blocks: true })
          images.set(f.id + '-' + i, canvas)
          const rows = normalizedRows(data, i, canvas)
          const zoom = page.getViewport({ scale: closeScale })
          const region = closerRegion(rows, zoom.height)
          if (region) {
            const crop = document.createElement('canvas')
            crop.width = Math.ceil(zoom.width)
            crop.height = region.height
            await page.render({ canvas: crop, viewport: zoom, transform: [1, 0, 0, 1, 0, -region.top] })
              .promise
            signal.throwIfAborted()
            const next = await worker.recognize(crop, {}, { blocks: true })
            keepCloserReading(region.row, next.data)
          }
          page.cleanup()
          file.rows.push(...rows)
        }
      } finally {
        await pdf.destroy()
      }
      files.push(file)
    }
    signal.throwIfAborted()
    return { images, files }
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}
