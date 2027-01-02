/** Apply the versioned schema to this local demo database. Never addresses a remote DB. */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
if (!existsSync('dist/server/wrangler.json'))
  throw Error('Run npm run build before setting up local storage.')
const execute = (...args) => {
  const command = [
    '--import',
    './scripts/sites-env.mjs',
    './node_modules/wrangler/bin/wrangler.js',
    'd1',
    'execute',
    'DB',
    '--local',
    '--config',
    'dist/server/wrangler.json',
    '--persist-to',
    '.wrangler/v5',
    '--json',
    ...args,
  ]
  const result = spawnSync(process.execPath, command, { encoding: 'utf8' })
  if (result.status !== 0) throw Error(result.stderr || result.stdout || 'Could not read local D1.')
  return JSON.parse(result.stdout)
}
const tables = () => {
  const result = execute(
    '--command',
    "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('journal','desks','transfers') ORDER BY name",
  )
  return result[0].results.map((x) => x.name).join()
}
const existing = tables()
if (!existing) execute('--file', 'drizzle/0000_sturdy_magik.sql')
if (tables() === 'desks,journal') execute('--file', 'drizzle/0001_policy_delivery.sql')
if (tables() !== 'desks,journal,transfers')
  throw Error('Local schema is incomplete. Inspect .wrangler/v5 before making changes.')
console.log(existing ? 'Local database already initialized.' : 'Local database ready.')
