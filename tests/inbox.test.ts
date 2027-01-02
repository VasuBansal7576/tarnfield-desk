import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canImport } from '../domain/inbox'
import { type Desk, type Snapshot, type Role, DeskError } from '../domain/model'
import { makeMail } from '../server/mail'
import { planInbox, importInbox } from '../server/inbox'
import { validateTrail } from '../server/workflow'
import seeds from '../server/generated/initial.json'

const file = (id: string) => readFileSync('public/samples/' + id + '.eml')
const initial = seeds as unknown as Snapshot[]
const items = [...new Map(initial.map(({ state }) => [state.id, state])).values()]
const plan = (mail: Uint8Array[]) => planInbox(mail, items, 'sandbox')
const insert = (b: Uint8Array, header: string) => Buffer.concat([Buffer.from(header + '\r\n'), b])
const morning = ['E27-2', 'N04R', 'G76-1', 'K87-2', 'N01', 'E27-1', 'N06R'].map(file)
const change = (b: Uint8Array, a: RegExp, s: string) =>
  Buffer.from(Buffer.from(b).toString('latin1').replace(a, s), 'latin1')
function environment(role: Role = 'assistant') {
  const history = new Map(items.map((s) => [s.id, initial.filter((x) => x.state.id === s.id)]))
  return {
    session: { key: 'practice', run: 'test', actor: role },
    async latest(): Promise<Desk> {
      return {
        run: this.session.run,
        role,
        items: [...history.values()].map((x) => x.at(-1)!.state),
        events: [],
        samples: [],
      }
    },
    async history(id: string) {
      return history.get(id) ?? []
    },
    async preserve() {},
    async save(x: Snapshot, r: number) {
      const trail = history.get(x.state.id) ?? []
      assert.equal(trail.length, r)
      history.set(x.state.id, [...trail, x])
    },
  }
}

test('The preview links out-of-order mail, keeps the original bytes, and never opens a file or calls a reader', async () => {
  const db = environment()
  let attempts = 0
  const first = await importInbox(db, morning, undefined, async () => {
    attempts++
    throw Error()
  })
  assert.equal(attempts, 0)
  assert.equal(first.applied, false)
  assert.equal((await db.latest()).items.length, 13)
  assert.deepEqual(
    first.rows
      .filter(canImport)
      .map((x) => x.route)
      .sort(),
    ['new', 'new', 'reply', 'reply', 'reply'],
  )
  assert.equal(first.rows.find((x) => x.slot === 3)?.route, 'review')
  assert.equal(first.rows.find((x) => x.slot === 4)?.route, 'duplicate')
  const id = first.rows.find((x) => x.slot === 5)!.caseId!
  assert.equal(first.rows.find((x) => x.slot === 0)?.caseId, id)
  assert.equal(first.rows.find((x) => x.slot === 0)?.revision, 1)
  const receipt = await importInbox(db, morning, first.key)
  assert.equal(receipt.rows.filter((x) => x.saved).length, 5)
  assert.equal((await db.latest()).items.length, 15)
  assert.ok(await validateTrail(await db.history(id)))
  assert.equal((await db.history(id)).at(-1)?.state.messages.length, 2)
  await assert.rejects(importInbox(db, morning, first.key), /changed/)
  const again = await importInbox(db, morning)
  assert.equal(again.rows.filter(canImport).length, 0)
  assert.equal(again.rows.filter((x) => x.route === 'duplicate').length, 6)
})
test('Authority cannot survive a matching correction and a stale or cross-workspace preview is rejected', async () => {
  const db = environment(),
    c = items.find((s) => s.id === 'TF-1046')!
  assert.ok(c.verification)
  const mail = [
    makeMail('Please hold this application for a new valuation.', 'RE: Schedule', '', [], c.messages.at(-1)),
  ]
  const before = await importInbox(db, mail)
  assert.ok(before.rows[0].withdraws)
  await assert.rejects(importInbox(db, [file('T05')], before.key), /changed/)
  await assert.rejects(importInbox(db, mail, (await plan(mail)).key), /changed/)
  await assert.rejects(importInbox(environment('underwriter'), mail), /assistant/)
  assert.equal((await importInbox(db, mail, before.key)).rows[0].saved, true)
  const s = (await db.history(c.id)).at(-1)!.state
  assert.equal(s.verification, undefined)
  assert.equal(s.owner, 'assistant')
  assert.equal(s.messages.at(-1)?.reading.intent, 'hold')
})
test('Competing replies, altered originals, missing parents and incorrect senders remain unlinked', async () => {
  const badParent = change(file('N04'), /^Subject:.+$/im, 'Subject: Another instruction')
  const family = await plan([file('N04R'), badParent])
  assert.equal(family.rows.filter(canImport).length, 0)
  const conflicting = await plan([insert(file('N04R'), 'References: <different@broker.example>')])
  assert.equal(conflicting.rows[0].route, 'review')
  const origin = file('E27-1'),
    reply = file('E27-2')
  const twin = change(reply, /^Message-ID:.+$/im, 'Message-ID: <twin@agency.example>')
  const siblings = await plan([reply, twin, origin])
  assert.deepEqual(
    siblings.rows.filter(canImport).map((x) => x.slot),
    [2],
  )
  const altered = change(origin, /^Subject:.+$/im, 'Subject: Terms changed')
  assert.equal((await plan([origin, altered, reply])).rows.filter(canImport).length, 0)
  const mistaken = change(reply, /^From:.+$/im, 'From: bob@other.example')
  assert.equal((await plan([origin, mistaken])).rows.filter(canImport).length, 1)
  const noParent = change(reply, /^In-Reply-To:.+\r?\n/im, '')
  assert.equal((await plan([noParent])).rows[0].route, 'review')
  const repeated = await plan([origin, insert(origin, 'Received: daily transfer'), reply])
  assert.equal(repeated.rows.filter((x) => x.route === 'duplicate').length, 1)
  assert.equal(repeated.rows.filter(canImport).length, 2)
  const malformed = await plan([Buffer.from('Bad'), insert(origin, 'From: extra@bad.example'), file('N06R')])
  assert.equal(malformed.rows.filter(canImport).length, 1)
  await assert.rejects(plan(Array(11).fill(origin)), /one to ten/)
  await assert.rejects(plan([Buffer.alloc(3_000_001)]), /3 MB/)
})
test('Old, closed or ambiguous recipients cannot be silently chosen', async () => {
  const stale = items.find((s) => s.id === 'TF-1040')!
  const earlier = makeMail('A new instruction.', 'A note', '', [], stale.messages[0])
  const closed = items.find((s) => s.id === 'TF-1039')!
  const last = makeMail('New note.', 'A note', '', [], closed.messages.at(-1))
  const r = await plan([earlier, last])
  assert.equal(r.rows.filter(canImport).length, 0)
  assert.match(r.rows[0].reason, /later message/)
  assert.match(r.rows[1].reason, /closed/)
  const base = items.find((s) => s.id === 'TF-1045')!
  const multi = await planInbox([file('N04R')], [base, { ...base, id: 'TF-COPY' }], 'demo')
  assert.equal(multi.rows[0].route, 'review')
  assert.match(multi.rows[0].reason, /multiple/)
})
test('A rejected parent stops dependent mail. An uncertain write never gets retried', async () => {
  const db = environment()
  const packet = [file('E27-1'), file('E27-2'), file('N04R')]
  const failed = await importInbox(db, packet)
  const save = db.save.bind(db)
  let calls = 0
  db.save = async (snap, rev) => {
    calls++
    if (!rev) throw new DeskError('Case changed during processing.', 409)
    return save(snap, rev)
  }
  const result = await importInbox(db, packet, failed.key)
  assert.equal(calls, 2)
  assert.equal(result.rows.filter((x) => x.saved).length, 1)
  assert.match(result.rows.find((x) => x.slot === 1)!.reason, /Skipped/)
  const db2 = environment()
  let attempts = 0
  db2.save = async () => {
    attempts++
    throw Error('unknown save')
  }
  const uncertain = await importInbox(db2, packet, failed.key)
  assert.ok(uncertain.rows[0].uncertain)
  assert.equal(attempts, 1)
  assert.equal(uncertain.rows.filter(canImport).length, 0)
})
