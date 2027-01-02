/** Assemble a single HTML file. No site deployment, remote endpoints, or keys. */
import { build } from 'esbuild'
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
const raw = readFileSync
const text = (name) => raw(name, 'utf8')
const b64 = (bytes) => Buffer.from(bytes).toString('base64')
const pack = (bytes) => b64(gzipSync(bytes, { level: 9 }))
const packages = new Set([
  'node_modules/@fontsource-variable/inter',
  'node_modules/@fontsource-variable/manrope',
  'node_modules/tesseract.js-core',
  'node_modules/@tesseract.js-data/eng',
])
const bindings = resolve('standalone/bindings.ts')
const local = {
  name: 'standalone',
  setup(plugin) {
    plugin.onResolve({ filter: /^(cloudflare:workers|.*\/server\/frontier)$/ }, () => ({ path: bindings }))
    // Unreachable Node-only requires in the browser edition of sql.js.
    plugin.onResolve({ filter: /^(crypto|path|fs)$/ }, ({ importer, path }) =>
      /\/sql\.js\/dist\/sql-wasm\.js$/.test(importer) ? { path, namespace: 'node-only' } : undefined,
    )
    plugin.onLoad({ filter: /.*/, namespace: 'node-only' }, () => ({ contents: 'module.exports = {}' }))
  },
}
async function bundle(target) {
  // A module worker loaded from a file URL has an opaque origin in Chromium.
  // Use an inlined classic worker so no module fetch is needed.
  const worker = target.endsWith('/worker.ts')
  const result = await build({
    entryPoints: [target],
    format: worker ? 'iife' : 'esm',
    target: 'es2022',
    platform: 'browser',
    bundle: true,
    metafile: true,
    write: false,
    minify: true,
    legalComments: 'inline',
    plugins: [local],
    loader: { '.wasm': 'binary', '.sql': 'text' },
    define: {
      'process.env.NODE_ENV': '"production"',
      ...(worker ? { 'import.meta.url': 'self.location.href', 'import.meta.resolve': 'undefined' } : {}),
    },
  })
  for (const file of Object.keys(result.metafile.inputs)) {
    if (file.startsWith('node_modules/')) {
      let dir = dirname(file)
      while (dir.includes('node_modules') && !existsSync(join(dir, 'package.json'))) dir = dirname(dir)
      while (dir.includes('node_modules') && !JSON.parse(text(join(dir, 'package.json'))).name) {
        dir = dirname(dir)
        while (dir.includes('node_modules') && !existsSync(join(dir, 'package.json'))) dir = dirname(dir)
      }
      if (dir.includes('node_modules')) packages.add(dir)
    }
    if (/server\/frontier\.ts|\.openai\/|\.env$/.test(file)) throw Error('Unexpected input ' + file)
  }
  for (const output of Object.values(result.metafile.outputs))
    if (output.imports.length) throw Error('External imports in ' + target)
  if (result.outputFiles.length !== 1) throw Error('Cannot embed split bundle.')
  return result.outputFiles[0].contents
}
const service = await bundle('standalone/worker.ts')
const app = await bundle('standalone/client.tsx')
function notices() {
  const parts = ['Tarnfield · Third-party software notices\nThese components are bundled locally.']
  for (const dir of [...packages].sort()) {
    const info = JSON.parse(text(join(dir, 'package.json')))
    const files = readdirSync(dir).filter((s) => /^(licen[sc]e|notice|copying)(\.|$)/i.test(s))
    const extra =
      info.name === 'unpdf'
        ? readdirSync(dir + '/dist/licenses')
            .sort()
            .map((s) => 'dist/licenses/' + s)
        : []
    if (info.name === 'tesseract.js') extra.push('dist/worker.min.js.LICENSE.txt')
    const credits = [...files.sort(), ...extra].map((s) => text(join(dir, s)))
    if (!credits.length) {
      // Both dependencies carry MIT and author metadata with no LICENSE file.
      if (info.license !== 'MIT' || !['@tesseract.js-data/eng', '@nodable/entities'].includes(info.name))
        throw Error('Review distribution notices for ' + info.name)
      const author = typeof info.author === 'string' ? info.author.split(/[<(]/)[0].trim() : info.author.name
      const license = text('node_modules/fast-xml-parser/LICENSE')
      const terms = license.slice(license.indexOf('Permission is hereby granted'))
      credits.push('Author · ' + author + '\n\n' + terms)
    }
    parts.push(
      [info.name + ' ' + info.version, info.license || '', info.homepage || '', ...credits].join('\n'),
    )
  }
  return parts.join('\n\n-----------------------------------------------------\n\n')
}
const styles = text('app/globals.css')
  .replace(/@import '\.\/([\w.-]+\.css)';/g, (_, file) => text('app/' + file))
  .replace(
    /url\('(@fontsource-variable\/[^']+\.woff2)'\)/g,
    (_, file) => 'url(data:font/woff2;base64,' + b64(raw('node_modules/' + file)) + ')',
  )
if (/@import |<\/style|url\((?!["']?data:)/i.test(styles)) throw Error('External style reference')
const scripts = {
  client: pack(app),
  service: pack(service),
  'agent-reader': pack(raw('public/ai/worker.js')),
  ...Object.fromEntries(
    readdirSync('public/ai')
      .filter((x) => x.endsWith('.bin'))
      .map((x) => [x, b64(raw('public/ai/' + x))]),
  ),
  'pdf-reader': pack(raw('public/pdf.worker.min.mjs')),
  scanner: pack(
    text('standalone/scanner.js') +
      '\n;\n' +
      text('public/scan/tesseract-core-lstm.wasm.js') +
      '\n;\n' +
      text('public/scan/worker.min.js'),
  ),
  english: b64(raw('public/scan/eng.traineddata.gz')),
  credits: b64(notices() + '\n\n' + text('public/ai/notices.txt')),
}
const output = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data: blob:; img-src data: blob:; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>Tarnfield · Underwriting desk · Offline</title>
<link rel="icon" href="data:image/svg+xml;base64,${b64(raw('public/favicon.svg'))}">
<style>${styles}
#root{display:contents}
#launch{margin:15vh auto;max-width:540px;padding:28px;color:#244348;line-height:1.7}
#launch h1{font-size:24px;letter-spacing:-.8px;color:#102d33;margin:0 0 10px}
</style>
</head><body>
<div id="root"><section id="launch" role="status"><h1>Tarnfield</h1>
<p id="status">Opening the local underwriting desk…</p>
<noscript>Open this file in a browser with JavaScript and local storage enabled.</noscript>
</section></div>
${Object.entries(scripts)
  .map(([name, body]) => '<script id="' + name + '" type="application/octet-stream">' + body + '</script>')
  .join('\n')}
<script type="module">
try{
  if(!globalThis.crypto?.subtle||!globalThis.indexedDB||!globalThis.DecompressionStream)throw Error()
  const text=atob(document.getElementById('client').textContent)
  const bytes=new Uint8Array(text.length)
  for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i)
  const source=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
  await import(url)
  URL.revokeObjectURL(url)
}catch(e){
  console.error('Cannot open the local desk.',e instanceof Error?e.name:'Failed')
  const notice=document.getElementById('status')
  if(notice)notice.textContent='Open this HTML file directly in a current desktop browser with local storage enabled. You can also start the installed desk using Start-Tarnfield.command.'
}
</script></body></html>
`
const file = 'work/standalone/Tarnfield-v5-desk.html'
mkdirSync(dirname(file), { recursive: true })
writeFileSync(file, output)
console.log(file, Buffer.byteLength(output), 'bytes', createHash('sha256').update(output).digest('hex'))
