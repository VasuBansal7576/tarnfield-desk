import { z } from 'zod'
import { env } from 'cloudflare:workers'
import { privateReader } from '../../../server/frontier'
import { DeskError, from64, requireThat, sha, type Message } from '../../../domain/model'
import { route, response, ensureSynthetic, verifyMail } from '../../../server/http'
import { pickSample } from '../../../server/store'
import { openSubmission, receive, act } from '../../../server/workflow'
import { makeMail } from '../../../server/mail'
import { reviewPlan, confirmReview, reviewSchema } from '../../../server/review'
import { importInbox } from '../../../server/inbox'
import { MAIL_COUNT } from '../../../domain/inbox'
import { catalog, repliesFor } from '../../../content/catalog'

export const dynamic = 'force-dynamic'
export function GET(req: Request) {
  const q = new URL(req.url).searchParams
  const review = q.get('review')
  if (review)
    return route(req, async (db) => {
      requireThat(
        db.session.actor === 'assistant' && review.length <= 60,
        'Only assistants can prepare a review.',
        403,
      )
      const last = (await db.history(review)).at(-1)!
      requireThat(String(last.state.rev) === q.get('rev'), 'The case has changed.', 409)
      return response({ plan: await reviewPlan(last) }, db)
    })
  return route(req, async (db) => response(await db.latest(), db), true)
}
const actor = z.enum(['assistant', 'underwriter', 'senior', 'chief', 'auditor'])
const common = { run: z.string().regex(/^[0-9a-f]{64}$/), role: actor }
const existing = { id: z.string().max(60), rev: z.number().int().positive() }
const encoded = z
  .string()
  .max(4_000_000)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/)
const incoming = z.union([
  z.object({ sample: z.string().min(1).max(32) }).strict(),
  z.object({ raw: encoded }).strict(),
  z
    .object({
      subject: z.string().trim().min(1).max(200),
      body: z.string().trim().min(1).max(9000),
      sender: z.string().max(155),
      files: z.array(z.object({ name: z.string().max(120), data: encoded }).strict()).max(8),
    })
    .strict(),
])
const schema = z.discriminatedUnion('op', [
  z.object({ ...common, op: z.literal('role'), target: actor }).strict(),
  z.object({ ...common, op: z.literal('reset') }).strict(),
  z
    .object({
      ...common,
      op: z.literal('batch'),
      files: z.array(encoded).min(1).max(MAIL_COUNT),
      confirm: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .strict(),
  z.object({ ...common, op: z.literal('new'), input: incoming }).strict(),
  z.object({ ...common, ...existing, op: z.literal('reply'), input: incoming }).strict(),
  z.object({ ...common, ...existing, op: z.literal('review'), confirmation: reviewSchema }).strict(),
  z.object({ ...common, ...existing, op: z.literal('act'), action: z.unknown() }).strict(),
])
function decode(val: string) {
  try {
    return from64(val)
  } catch {
    throw new DeskError('Invalid file encoding. Choose the original message again.')
  }
}
function readInput(input: z.infer<typeof incoming>, parent?: Message) {
  if ('sample' in input) {
    const allowed = parent ? repliesFor(parent.sample) : catalog
    requireThat(
      allowed.some((t) => t.key === input.sample),
      'This example does not belong to the current thread.',
    )
    return { sample: input.sample, bytes: pickSample(input.sample) }
  }
  if ('raw' in input) return { bytes: decode(input.raw) }
  const files = input.files.map((item) => ({ filename: item.name, bytes: decode(item.data) }))
  return { bytes: makeMail(input.body, input.subject, input.sender, files, parent) }
}
async function body(req: Request) {
  const max = 4_200_000
  requireThat(
    req.headers.get('X-Tarnfield') === 'desk' &&
      req.headers.get('content-type')?.startsWith('application/json'),
    'Use the desk to update this workspace.',
    403,
  )
  requireThat(req.headers.get('Sec-Fetch-Site') !== 'cross-site', 'Open the desk in its own tab.', 403)
  requireThat(
    req.body && Number(req.headers.get('content-length')) <= max,
    'Request exceeds the 3 MB mail limit.',
    413,
  )
  const reader = req.body.getReader(),
    decoder = new TextDecoder()
  let size = 0,
    input = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    requireThat(size <= max, 'Request exceeds the 3 MB mail limit.', 413)
    input += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(input + decoder.decode())
  } catch {
    throw new DeskError('Invalid request.', 400)
  }
}
export function POST(req: Request) {
  return route(req, async (db) => {
    const parsed = schema.safeParse(await body(req))
    requireThat(parsed.success, 'Check the input fields or file sizes and try again.', 400)
    const p = parsed.data
    requireThat(
      p.run === db.session.run && p.role === db.session.actor,
      'Your role or workspace changed. Refresh to continue.',
      409,
    )
    const now = Date.now()
    let selected: string | undefined
    if (p.op === 'batch') {
      const mailbox = await importInbox(db, p.files.map(decode), p.confirm, privateReader(env))
      return response({ ...(await db.latest()), mailbox }, db)
    }
    if (p.op === 'role' || p.op === 'reset') {
      await db.setRole(p.op === 'reset' ? 'assistant' : p.target, p.op === 'reset')
    } else if (p.op === 'new') {
      requireThat(p.role === 'assistant', 'Switch to the assistant to open new broker mail.', 403)
      const { bytes, sample } = readInput(p.input)
      const prior = await db.latest()
      requireThat(
        prior.items.length < 40,
        'The demo workspace is full. Use the demo guide to start a fresh one.',
      )
      const id = sample
        ? 'TF-' + crypto.randomUUID().slice(0, 8).toUpperCase()
        : 'TF-' + (await sha(bytes)).slice(0, 12).toUpperCase()
      const created = await openSubmission(bytes, id, now, sample, false, privateReader(env))
      const m = created.state.messages[0]
      ensureSynthetic(m)
      if (!sample) {
        const priorCase = prior.items.find((item) =>
          item.messages.some((x) => (x.contentHash ?? x.hash) === (m.contentHash ?? m.hash) || x.id === m.id),
        )
        requireThat(!priorCase, 'This message is already on file under ' + priorCase?.id + '.', 409)
      }
      await db.preserve(m, bytes)
      await db.save(created, 0)
      selected = id
    } else {
      const history = await db.history(p.id)
      const latest = history.at(-1)!
      requireThat(p.rev === latest.state.rev, 'This case has changed. Refresh before you continue.', 409)
      const timestamp = Math.max(now, latest.event.time + 1)
      if (p.op === 'review') {
        const steps = await confirmReview(latest, p.confirmation, p.role, timestamp)
        await verifyMail(db, latest.state)
        await db.saveRevisions(steps, p.rev)
      } else if (p.op === 'reply') {
        const { bytes, sample } = readInput(p.input, latest.state.messages.at(-1))
        const next = await receive(latest, bytes, p.role, timestamp, sample, privateReader(env))
        const m = next.state.messages.at(-1)!
        ensureSynthetic(m)
        await db.preserve(m, bytes)
        await db.save(next, p.rev)
      } else {
        const next = await act(latest, p.action, p.role, timestamp)
        if (next.state.verification || next.state.files.some((f) => f.scan))
          await verifyMail(db, latest.state)
        await db.save(next, p.rev)
      }
      selected = p.id
    }
    return response({ ...(await db.latest()), selected }, db)
  })
}
