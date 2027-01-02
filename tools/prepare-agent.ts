import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { weights, vocabulary, runtimeHash } from '../agent/version'

export async function prepareAgent() {
  mkdirSync('public/ai', { recursive: true })
  for (const [source, file, sha] of [
    ['weights/reader.onnx', 'reader', weights],
    ['weights/vocab.txt', 'vocab', vocabulary],
    ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'runtime', runtimeHash],
  ]) {
    const data = readFileSync(source)
    if (createHash('sha256').update(data).digest('hex') !== sha) throw Error('Invalid reader asset ' + source)
    const out = 'public/ai/' + file + '-' + sha.slice(0, 10) + '.bin'
    const packed = gzipSync(data, { level: 4 })
    if (!existsSync(out) || !readFileSync(out).equals(packed)) writeFileSync(out, packed)
  }
  const notices = ['README.md', 'LICENSE-Apache.txt', 'ONNX-LICENSE.txt', 'ONNX-ThirdPartyNotices.txt']
  writeFileSync(
    'public/ai/notices.txt',
    notices.map((f) => readFileSync('weights/' + f, 'utf8')).join('\n\n'),
  )
  const worker = await build({
    entryPoints: ['agent/worker.ts'],
    outfile: 'public/ai/worker.js',
    format: 'iife',
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'inline',
    metafile: true,
    define: {
      'import.meta.url': 'self.location.href',
      'import.meta.resolve': 'undefined',
      'process.env.NODE_ENV': '"production"',
    },
  })
  if (Object.values(worker.metafile.outputs).some((v) => v.imports.length))
    throw Error('Reader cannot depend on external imports.')
}
