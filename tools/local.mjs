/** A single local entry point. Start on loopback, in a separate V5 database. */
import { createServer } from 'node:net'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const host = '127.0.0.1'
const port = Number(process.argv[2] ?? 8835)
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error('Choose a local port between 1024 and 65535.')
const target = 'http://' + host + ':' + port
const check = createServer()
const available = await new Promise((resolve, reject) => {
  check.once('error', (e) => (e.code === 'EADDRINUSE' ? resolve(false) : reject(e)))
  check.listen({ host, port }, () => check.close(() => resolve(true)))
})
if (!available) {
  const known = await fetch(target + '/', { redirect: 'error', signal: AbortSignal.timeout(2500) })
    .then(async (r) => r.ok && /<title[^>]*>[^<]*Tarnfield/i.test(await r.text()))
    .catch(() => false)
  if (known) {
    console.log('Tarnfield is already available at ' + target)
    process.exit(0)
  }
  throw Error('The port is busy. Try npm run local -- ' + (port < 65535 ? port + 1 : 8835))
}
const npm = (...args) => {
  const run = process.env.npm_execpath
  const result = spawnSync(run ? process.execPath : 'npm', run ? [run, ...args] : args, {
    stdio: 'inherit',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NEXT_TELEMETRY_DISABLED: '1' },
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
if (!existsSync('node_modules/wrangler/bin/wrangler.js')) throw Error('Run npm ci before the first launch.')
console.log('Preparing the local practice inbox. When the server is ready, open ' + target)
npm('run', 'build')
npm('run', 'db:local')
npm('start', '--', '--port', String(port), '--show-interactive-dev-session=false')
