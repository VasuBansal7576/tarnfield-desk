import type { Database, SqlValue } from 'sql.js'

/** Only the D1 and R2 operations used by server/store.ts. We run its SQL
 * and the actual migrations, including the conditional revision writes. */
class Query {
  constructor(
    readonly store: LocalSql,
    readonly sql: string,
    readonly values: SqlValue[] = [],
  ) {}
  bind(...values: SqlValue[]) {
    return new Query(this.store, this.sql, values)
  }
  private read(first: boolean) {
    const statement = this.store.db.prepare(this.sql, this.values)
    try {
      const results: Record<string, SqlValue>[] = []
      while (statement.step()) {
        results.push(statement.getAsObject())
        if (first) break
      }
      return results
    } finally {
      statement.free()
    }
  }
  async all() {
    return { results: this.read(false) }
  }
  async first() {
    return this.read(true)[0] ?? null
  }
  write() {
    this.store.db.run(this.sql, this.values)
    const changes = this.store.db.getRowsModified()
    if (changes) this.store.dirty = true
    return { meta: { changes } }
  }
  async run() {
    return this.write()
  }
}

export class LocalSql {
  dirty = false
  constructor(readonly db: Database) {}
  prepare(sql: string) {
    return new Query(this, sql)
  }
  async batch(statements: Query[]) {
    const dirty = this.dirty
    this.db.run('BEGIN')
    try {
      const results = statements.map((statement) => statement.write())
      this.db.run('COMMIT')
      return results
    } catch (error) {
      this.db.run('ROLLBACK')
      this.dirty = dirty
      throw error
    }
  }
  // Original synthetic messages stay in the same saved image as the journal.
  async put(key: string, bytes: Uint8Array) {
    await this.prepare('INSERT OR IGNORE INTO original_mail (id,bytes) VALUES (?,?)').bind(key, bytes).run()
  }
  async get(key: string) {
    const row = await this.prepare('SELECT bytes FROM original_mail WHERE id=?').bind(key).first()
    const data = row?.bytes
    return data instanceof Uint8Array ? { arrayBuffer: async () => new Uint8Array(data).buffer } : null
  }
  async initialize(migrations: string, sessionKey: string, run: string) {
    this.db.run(migrations)
    this.db.run('CREATE TABLE original_mail (id TEXT PRIMARY KEY NOT NULL, bytes BLOB NOT NULL)')
    await this.prepare('INSERT INTO desks (key,run,actor,created) VALUES (?,?,?,?)')
      .bind(sessionKey, run, 'assistant', Date.now())
      .run()
    this.dirty = true
  }
  bindings() {
    // LocalSql deliberately has no remote D1/R2 implementation or credentials.
    return { DB: this as unknown as D1Database, BUCKET: this as unknown as R2Bucket }
  }
}
