import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import sql from 'sql.js'
import { sha, type Role } from '../domain/model'
import { LocalSql } from '../standalone/sqlite'
import { Store } from '../server/store'
import { importInbox } from '../server/inbox'
import { act } from '../server/workflow'

const schema = ['0000_sturdy_magik', '0001_policy_delivery']
  .map((s) => readFileSync('drizzle/' + s + '.sql', 'utf8'))
  .join('\n')
const token = 'c'.repeat(64)
const open = (storage: LocalSql, seat?: Role) =>
  Store.authenticate(
    storage.bindings(),
    new Request('https://offline.invalid/api/desk' + (seat ? '?seat=' + seat : ''), {
      headers: { Cookie: 'tf_desk_v5=' + token },
    }),
  )
async function prepare() {
  const SQL = await sql()
  const storage = new LocalSql(new SQL.Database())
  await storage.initialize(schema, await sha(token), 'e'.repeat(64))
  return storage
}

test('Offline storage reopens a mixed inbox and verifies imported evidence, including a reply that arrived first', async (t) => {
  const local = await prepare()
  t.after(() => local.db.close())
  const desk = await open(local)
  const incoming = ['E27-2', 'N04R', 'G76-1', 'K87-2', 'N01', 'E27-1', 'N06R'].map(
    (k) => new Uint8Array(readFileSync('public/samples/' + k + '.eml')),
  )
  const preview = await importInbox(desk, incoming)
  assert.equal((await desk.latest()).items.length, 13)
  const receipt = await importInbox(desk, incoming, preview.key)
  assert.equal(receipt.rows.filter((x) => x.saved).length, 5)
  const id = receipt.rows.find((x) => x.slot === 5)!.caseId!
  const SQL = await sql()
  const memory = new LocalSql(new SQL.Database(local.db.export()))
  t.after(() => memory.db.close())
  const saved = await open(memory)
  assert.equal((await saved.latest()).items.length, 15)
  const timeline = await saved.history(id)
  assert.equal(timeline.length, 2)
  const [first, reply] = timeline.at(-1)!.state.messages
  assert.deepEqual(await saved.original(first), incoming[5])
  assert.deepEqual(await saved.original(reply), incoming[0])
  memory.db.run('UPDATE original_mail SET bytes=? WHERE id=?', [
    incoming[4],
    saved.session.run + '/' + first.hash,
  ])
  await assert.rejects(saved.original(first), /verify the original/)
})

test('Offline SQL rejects a duplicate request and stale role without a second receipt', async (t) => {
  const storage = await prepare()
  t.after(() => storage.db.close())
  const owner = await open(storage),
    other = await open(storage, 'assistant')
  const id = 'TF-1040'
  const initial = (await owner.history(id)).at(-1)!
  const ask = () =>
    act(
      initial,
      { type: 'send', body: initial.state.analysis.draft, approve: true },
      'assistant',
      initial.state.updated + 7500,
    )
  const request = await ask()
  await owner.save(request, initial.state.rev)
  await assert.rejects(other.save(await ask(), initial.state.rev), /changed in another tab/)
  const history = await other.history(id)
  assert.equal(history.length, 4)
  assert.equal((await other.deliveries(history)).length, history.filter((h) => h.event.transfer).length)
  await assert.rejects(other.setRole('chief'), /main desk/)
  await owner.setRole('assistant', true)
  assert.notEqual(owner.session.run, other.session.run)
  const second = (await other.history('TF-1048')).at(-1)!
  const attempt = await act(
    second,
    { type: 'send', body: second.state.analysis.draft, approve: true },
    'assistant',
    second.state.updated + 7500,
  )
  await assert.rejects(other.save(attempt, second.state.rev), /changed in another tab/)
  assert.equal((await owner.history(id)).length, 3)
})

test('Offline SQL rolls back the entire batch if one write fails', async (t) => {
  const local = await prepare()
  t.after(() => local.db.close())
  const statement = local
    .prepare('INSERT INTO original_mail (id,bytes) VALUES (?,?)')
    .bind('one', new Uint8Array([1, 2]))
  local.dirty = false
  await assert.rejects(local.batch([statement, statement]), /UNIQUE constraint/)
  assert.equal(await local.get('one'), null)
  assert.equal(local.dirty, false)
})
