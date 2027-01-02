import initSql from 'sql.js'
import wasmBinary from 'sql.js/dist/sql-wasm.wasm'
import schema from '../drizzle/0000_sturdy_magik.sql'
import transfers from '../drizzle/0001_policy_delivery.sql'
import { env } from './bindings'
import { LocalSql } from './sqlite'
import { connect, readImage, saveImage } from './storage'
import { GET, POST } from '../app/api/desk/route'
import { GET as getFile } from '../app/api/file/route'
import { DeskError, requireThat, sha } from '../domain/model'
import { download } from '../server/http'
import { pickSample } from '../server/store'
import type { LocalCall, LocalReply } from './protocol'

/** Synthetic in-process request. The stable demo seat is scoped to this local
 * file. Headers are read only by the inlined handlers. No request is sent. */
class LocalRequest extends Request {
  private readonly fields: Headers
  constructor(call: LocalCall) {
    super(new URL(call.url, 'https://offline.invalid'), { method: call.method, body: call.body })
    this.fields = new Headers({ Cookie: 'tf_desk_v5=' + call.workspace })
    if (call.method === 'POST') {
      this.fields.set('X-Tarnfield', 'desk')
      this.fields.set('Content-Type', 'application/json')
      this.fields.set('Content-Length', String(new TextEncoder().encode(call.body).length))
    }
  }
  get headers() {
    return this.fields
  }
}

async function dispatch(call: LocalCall, name: string): Promise<Response> {
  const req = new LocalRequest(call)
  const url = new URL(req.url)
  requireThat(url.origin === 'https://offline.invalid', 'Local requests only.')
  const example = /^\/samples\/([a-zA-Z0-9._-]+)\.eml$/.exec(url.pathname)
  if (example && call.method === 'GET')
    return download(pickSample(example[1]), example[1] + '.eml', 'message/rfc822')
  const handler =
    url.pathname === '/api/desk'
      ? call.method === 'POST'
        ? POST
        : GET
      : url.pathname === '/api/file' && call.method === 'GET'
        ? getFile
        : null
  requireThat(handler, 'Unknown local request.', 404)
  const SQL = await initSql({ wasmBinary: wasmBinary.buffer })
  const cache = await connect(name)
  try {
    const before = await readImage(cache)
    const store = new LocalSql(new SQL.Database(before?.bytes))
    try {
      if (!before) {
        const run = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
        await store.initialize(schema + '\n' + transfers, await sha(call.workspace), run)
      }
      Object.assign(env, store.bindings())
      const result = await handler(req)
      if (result.ok && store.dirty) await saveImage(cache, before?.serial ?? 0, store.db.export())
      return result
    } finally {
      delete env.DB
      delete env.BUCKET
      store.db.close()
    }
  } finally {
    cache.close()
  }
}

async function serve(call: LocalCall) {
  let result: Response
  try {
    requireThat(/^[0-9a-f]{64}$/.test(call.workspace), 'Invalid local workspace.')
    const name = 'tarnfield.03.' + call.workspace
    const execute = () => dispatch(call, name)
    // Serialise across role tabs when available. IndexedDB also verifies
    // the serial on save in browsers without Web Locks.
    result = navigator.locks ? await navigator.locks.request(name, execute) : await execute()
  } catch (error) {
    const known = error instanceof DeskError
    if (!known) console.error('Local desk failed', error instanceof Error ? error.name : 'Unknown failure')
    result = Response.json(
      {
        error: known
          ? error.message
          : 'Could not open local storage. Use a regular browser window with site data enabled, or start the installed desk.',
      },
      { status: known ? error.status : 500 },
    )
  }
  const body = await result.arrayBuffer()
  const reply: LocalReply = {
    id: call.id,
    status: result.status,
    headers: Array.from(result.headers.entries()),
    body,
  }
  self.postMessage(reply, { transfer: [body] })
}

let queue = Promise.resolve()
self.onmessage = (event: MessageEvent<LocalCall>) => {
  queue = queue
    .then(() => serve(event.data))
    .catch(() => {
      // Report the failure even if the response body could not be encoded.
      const reply: LocalReply = { id: event.data.id, status: 500, headers: [], body: new ArrayBuffer(0) }
      self.postMessage(reply)
    })
}
