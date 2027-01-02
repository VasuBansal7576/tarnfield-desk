import { sqliteTable, text, integer, primaryKey, index } from 'drizzle-orm/sqlite-core'

// The browser holds an opaque cookie. A demo desk is isolated from every other visitor.
export const desks = sqliteTable('desks', {
  key: text('key').primaryKey(),
  run: text('run').notNull(),
  actor: text('actor').notNull(),
  created: integer('created').notNull(),
})

// INSERT-only snapshots keep the active sources, actual findings and human action together.
// The revision key is also the compare-and-swap guard for simultaneous users/tabs.
export const journal = sqliteTable(
  'journal',
  {
    run: text('run').notNull(),
    key: text('case_id').notNull(),
    revision: integer('revision').notNull(),
    time: integer('event_time').notNull(),
    state: text('state').notNull(),
    entry: text('entry').notNull(),
    previous: text('previous').notNull(),
    digest: text('digest').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.run, table.key, table.revision] }),
    index('events_by_time').on(table.run, table.time),
  ],
)
/** Local recipients. One append-only receipt per journal revision. */
export const transfers = sqliteTable(
  'transfers',
  {
    run: text('run').notNull(),
    key: text('case_id').notNull(),
    revision: integer('revision').notNull(),
    source: text('source_digest').notNull(),
    payload: text('payload').notNull(),
  },
  (table) => [primaryKey({ columns: [table.run, table.key, table.revision] })],
)
