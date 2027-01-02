import { readFileSync, statSync } from 'node:fs'
import { verifyArchive } from './verify-pack'

const path = process.argv[2]
if (!path || !path.endsWith('.zip'))
  throw Error('Usage: npm run verify:audit -- path/to/case-audit.zip [expected-sha256]')
if (statSync(path).size >= 70_000_000) throw Error('Archive too large')
const { current, history, transfers, digest } = await verifyArchive(
  new Uint8Array(readFileSync(path)),
  process.argv[3],
)
console.log(
  'Consistent evidence for',
  current.id,
  '·',
  history.length,
  'revisions ·',
  current.files.length,
  'attachments ·',
  current.messages.length,
  'messages ·',
  transfers.length,
  'verified transfers',
)
console.log('Head SHA-256', digest)
console.log(
  'This verifies consistency. Identity and independent timestamp attestation are outside this simulation.',
)
