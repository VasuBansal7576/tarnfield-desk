import { env } from 'cloudflare:workers'
import {
  DeskError,
  requireThat,
  sha,
  type Message,
  type DocumentFile,
  type Submission,
} from '../domain/model'
import { Store, cacheControl } from './store'
import { unpack, contents } from './mail'

export function response(data: unknown, store?: Store, status = 200) {
  const headers = new Headers(cacheControl)
  if (store?.session.cookie) headers.set('Set-Cookie', store.session.cookie)
  return Response.json(data, { headers, status })
}
export async function route(request: Request, run: (db: Store) => Promise<Response>, init = false) {
  try {
    const store = await Store.authenticate(env, request, init)
    return await run(store)
  } catch (error) {
    if (error instanceof DeskError) return response({ error: error.message }, undefined, error.status)
    // Avoid recording message bodies, addresses or untrusted input on failure.
    console.error('Desk endpoint failed', error instanceof Error ? error.name : 'Unknown failure')
    return response(
      { error: 'The desk could not complete this request. Refresh the case to check its latest status.' },
      undefined,
      500,
    )
  }
}
export async function attachment(store: Store, s: Submission, f: DocumentFile) {
  const message = s.messages.find((m) => m.number === f.mail)
  requireThat(message, 'Source email unavailable.', 404)
  const original = await store.original(message)
  const file = (await unpack(original)).attachments[f.index]
  requireThat(file, 'Attachment unavailable.', 404)
  const bytes = contents(file.content)
  requireThat((await sha(bytes)) === f.id, 'The attachment differs from the recorded copy.', 409)
  return bytes
}
export async function verifyMail(store: Store, s: Submission) {
  for (const m of s.messages) await store.original(m)
}
export function ensureSynthetic(m: Message) {
  requireThat(
    /^[^@\s]+@[\w.-]+\.example$/i.test(m.sender),
    'Only synthetic broker mail from a .example address is accepted.',
  )
}
export function download(bytes: Uint8Array, name: string, mime: string) {
  const headers = new Headers(cacheControl)
  headers.set('Content-Disposition', 'attachment; filename="' + name.replace(/[^\w. ()-]/g, '_') + '"')
  headers.set('Content-Type', mime)
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox")
  return new Response(new Uint8Array(bytes), { headers })
}
