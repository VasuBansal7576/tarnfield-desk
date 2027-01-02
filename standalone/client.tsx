import { loadAssets } from '../agent/assets'
import { createRoot } from 'react-dom/client'
import Desk from '../desk/Desk'
import { runtime, type DeskRuntime } from '../desk/runtime'
import { sha } from '../domain/model'
import type { LocalCall, LocalReply } from './protocol'

function binary(name: string) {
  const enc = document.getElementById(name)?.textContent
  if (!enc) throw Error('Missing embedded file ' + name)
  const text = atob(enc)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

const assets = new Map<string, Promise<string>>()
function script(name: string) {
  if (!assets.has(name)) {
    assets.set(
      name,
      (async () => {
        const packed = new Blob([binary(name)])
        const source = await new Response(
          packed.stream().pipeThrough(new DecompressionStream('gzip')),
        ).arrayBuffer()
        return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
      })(),
    )
  }
  return assets.get(name)!
}

async function prepare() {
  const workspace = await sha('tarnfield/05/' + location.origin + location.pathname)
  const worker = new Worker(await script('service'), { name: 'Tarnfield local desk' })
  let count = 0
  type Pending = { resolve: (response: Response) => void; reject: (why: unknown) => void; clear: () => void }
  const pending = new Map<number, Pending>()
  let failed = false
  function workerError() {
    failed = true
    worker.terminate()
    for (const q of pending.values()) {
      q.clear()
      q.reject(Error('The local reader stopped. Reopen this file or use the installed version.'))
    }
    pending.clear()
  }
  worker.onerror = workerError
  worker.onmessageerror = workerError
  worker.onmessage = (event: MessageEvent<LocalReply>) => {
    const { id, body, status, headers } = event.data
    const q = pending.get(id)
    if (!q) return
    q.clear()
    pending.delete(id)
    q.resolve(new Response(body, { status, headers }))
  }
  const request: DeskRuntime['request'] = (url, init = {}) =>
    new Promise((resolve, reject) => {
      if (failed) throw Error('Reopen the HTML file to restart the local reader.')
      if (!/^\/(?:api\/(?:desk|file)(?:\?|$)|samples\/)/.test(url))
        throw Error('This copy works offline only.')
      const method = init.method ?? 'GET'
      if ((method !== 'GET' && method !== 'POST') || (init.body != null && typeof init.body !== 'string'))
        throw Error('Unsupported desk request.')
      const signal = init.signal
      signal?.throwIfAborted()
      const id = ++count
      const cancel = () => {
        pending.delete(id)
        reject(signal?.reason)
      }
      const clear = () => signal?.removeEventListener('abort', cancel)
      signal?.addEventListener('abort', cancel, { once: true })
      pending.set(id, { resolve, reject, clear })
      const call: LocalCall = { workspace, url, method, body: init.body ?? undefined, id }
      try {
        worker.postMessage(call)
      } catch (e) {
        clear()
        pending.delete(id)
        reject(e)
      }
    })
  return {
    request,
    offline: true,
    agentAssets: async () => loadAssets(await script('agent-reader'), async (file) => binary(file)),
    pdfWorker: () => script('pdf-reader'),
    scanner: async () => ({
      language: [{ code: 'eng', data: binary('english') }],
      workerPath: await script('scanner'),
    }),
  } satisfies DeskRuntime
}

function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.download = name
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

async function localDownload(path: string) {
  const response = await runtime.request(path)
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    throw Error(data.error || 'Cannot verify this download. Refresh the file and try again.')
  }
  const name = response.headers.get('content-disposition')?.match(/filename="([\w. ()-]+)"/)?.[1]
  if (!name) throw Error('No file is available for this action.')
  download(await response.blob(), name)
}

document.addEventListener(
  'click',
  (event) => {
    const anchor = event.target instanceof Element && event.target.closest('a[download]')
    if (!anchor) return
    const path = anchor.getAttribute('href') || ''
    if (path === '#credits') {
      event.preventDefault()
      download(new Blob([binary('credits')], { type: 'text/plain' }), 'Tarnfield-notices.txt')
      return
    }
    if (!path.startsWith('/api/file?') && !path.startsWith('/samples/')) return
    event.preventDefault()
    void localDownload(path).catch((e) => window.alert(e.message))
  },
  true,
)

Object.assign(runtime, await prepare())
createRoot(document.getElementById('root')!).render(<Desk />)
