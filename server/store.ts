import {
  DeskError,
  PEOPLE,
  sha,
  from64,
  requireThat,
  type Desk,
  type Snapshot,
  type Role,
  type EventRecord,
  type Message,
} from '../domain/model'
import { catalog } from '../content/catalog'
import rows from './generated/initial.json'
import encoded from './generated/mail.json'
import { validateTrail } from './workflow'

const seeds = rows as unknown as Snapshot[]
const samples: Record<string, string> = encoded
export const cacheControl = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Cookie',
}
export function pickSample(key: string) {
  requireThat(Object.hasOwn(samples, key), 'Unknown example.')
  return from64(samples[key])
}
export type Session = { key: string; run: string; actor: Role; cookie?: string }
function random() {
  return crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
}
export class Store {
  constructor(
    public db: D1Database,
    public bucket: R2Bucket,
    public session: Session,
  ) {}
  static async authenticate(env: Cloudflare.Env, req: Request, init = false) {
    requireThat(env.DB && env.BUCKET, 'Storage is still starting. Please try again.', 503)
    const token = req.headers.get('Cookie')?.match(/(?:^|; *)tf_desk=([0-9a-f]{64})(?:;|$)/)?.[1]
    if (token) {
      const session = await env.DB.prepare('SELECT key,run,actor FROM desks WHERE key=?')
        .bind(await sha(token))
        .first<Session>()
      if (session) return new Store(env.DB, env.BUCKET, session)
    }
    requireThat(init, 'Your demo session has expired. Reload to start a fresh workspace.', 401)
    const secret = random()
    const session: Session = {
      key: await sha(secret),
      run: random(),
      actor: 'assistant',
      cookie:
        'tf_desk=' +
        secret +
        '; Path=/; SameSite=Lax; HttpOnly; Max-Age=2592000' +
        (req.url.startsWith('https:') ? '; Secure' : ''),
    }
    await env.DB.prepare('INSERT INTO desks (key,run,actor,created) VALUES (?,?,?,?)')
      .bind(session.key, session.run, session.actor, Date.now())
      .run()
    return new Store(env.DB, env.BUCKET, session)
  }
  async setRole(role: Role, reset = false) {
    requireThat(Object.hasOwn(PEOPLE, role), 'Unknown demo role.')
    const run = reset ? random() : this.session.run
    const result = await this.db
      .prepare('UPDATE desks SET actor=?,run=? WHERE key=? AND run=? AND actor=?')
      .bind(role, run, this.session.key, this.session.run, this.session.actor)
      .run()
    requireThat(result.meta.changes === 1, 'Workspace changed in another tab. Refresh and try again.', 409)
    this.session.actor = role
    this.session.run = run
  }
  async latest(): Promise<Desk> {
    const { run, actor } = this.session
    const events = new Map(seeds.map(({ event: e }) => [e.caseId + '/' + e.revision, e]))
    const current = new Map(seeds.map((s) => [s.state.id, s.state]))
    const last = await this.db
      .prepare(
        `SELECT j.state FROM journal j INNER JOIN
      (SELECT case_id,MAX(revision) AS rev FROM journal WHERE run=? GROUP BY case_id) recent
      ON j.case_id=recent.case_id AND j.revision=recent.rev WHERE j.run=?`,
      )
      .bind(run, run)
      .all<{ state: string }>()
    const added = await this.db
      .prepare('SELECT entry FROM journal WHERE run=? ORDER BY event_time,revision')
      .bind(run)
      .all<{ entry: string }>()
    for (const row of last.results) {
      const s = JSON.parse(row.state)
      current.set(s.id, s)
    }
    for (const row of added.results) {
      const e = JSON.parse(row.entry) as EventRecord
      events.set(e.caseId + '/' + e.revision, e)
    }
    return {
      run,
      role: actor,
      items: [...current.values()].sort((a, b) => b.updated - a.updated),
      events: [...events.values()].sort((a, b) => b.time - a.time || b.revision - a.revision),
      samples: catalog,
    }
  }
  async history(id: string) {
    const added = await this.db
      .prepare('SELECT state,entry,previous,digest FROM journal WHERE run=? AND case_id=? ORDER BY revision')
      .bind(this.session.run, id)
      .all<{ state: string; entry: string; previous: string; digest: string }>()
    const all = added.results[0]?.previous === 'origin' ? [] : seeds.filter((s) => s.state.id === id)
    for (const r of added.results) {
      const event = JSON.parse(r.entry)
      requireThat(
        event.digest === r.digest && event.previous === r.previous,
        'Audit record failed verification.',
        409,
      )
      all.push({ state: JSON.parse(r.state), event })
    }
    requireThat(all.length, 'This submission is unavailable in this workspace.', 404)
    requireThat(await validateTrail(all), 'The audit trail is inconsistent. No action was taken.', 409)
    return all
  }
  async save(next: Snapshot, rev: number) {
    const { key, run, actor } = this.session
    const { state, event } = next
    requireThat(state.rev === rev + 1 && next.event.revision === state.rev, 'Revision mismatch.', 409)
    const initial = seeds.filter((s) => s.state.id === state.id)
    const base = initial.at(-1)?.state.rev ?? 0
    requireThat(state.rev <= 100, 'Start a fresh demo workspace after 100 actions on one case.')
    // Bind actor, current workspace, case and observed revision in the same statement.
    // Pin the original seed history on first use so a future release cannot
    // silently rewrite the evidence behind a visitor's later decisions.
    const statements = (rev === base ? initial : []).map(({ state: seed, event: e }) =>
      this.db
        .prepare(
          'INSERT OR IGNORE INTO journal (run,case_id,revision,event_time,state,entry,previous,digest) VALUES (?,?,?,?,?,?,?,?)',
        )
        .bind(run, seed.id, seed.rev, e.time, JSON.stringify(seed), JSON.stringify(e), e.previous, e.digest),
    )
    statements.push(
      this.db
        .prepare(
          `INSERT OR IGNORE INTO journal (run,case_id,revision,event_time,state,entry,previous,digest)
        SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM desks WHERE key=? AND run=? AND actor=?)
        AND COALESCE((SELECT MAX(revision) FROM journal WHERE run=? AND case_id=?),0)=?
        AND COALESCE((SELECT digest FROM journal WHERE run=? AND case_id=? ORDER BY revision DESC LIMIT 1),'origin')=?`,
        )
        .bind(
          run,
          state.id,
          state.rev,
          event.time,
          JSON.stringify(state),
          JSON.stringify(event),
          event.previous,
          event.digest,
          key,
          run,
          actor,
          run,
          state.id,
          rev,
          run,
          state.id,
          event.previous,
        ),
    )
    const r = (await this.db.batch(statements)).at(-1)!
    if (r.meta.changes !== 1)
      throw new DeskError('This file changed in another tab. Refresh it before taking an action.', 409)
  }
  async preserve(message: Message, raw: Uint8Array) {
    if (!message.sample)
      await this.bucket.put(this.session.run + '/' + message.hash, raw, {
        httpMetadata: { contentType: 'message/rfc822' },
      })
  }
  async original(m: Message) {
    const raw = m.sample
      ? pickSample(m.sample)
      : await this.bucket
          .get(this.session.run + '/' + m.hash)
          .then(async (f) => (f ? new Uint8Array(await f.arrayBuffer()) : null))
    requireThat(
      raw && (await sha(raw)) === m.hash,
      'Cannot verify the original email. Check the saved evidence.',
      409,
    )
    return raw
  }
}
