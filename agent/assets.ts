import { runtimeHash, weights, vocabulary } from './version'
export type AgentAssets = {
  url: string
  model: Uint8Array<ArrayBuffer>
  wasm: Uint8Array<ArrayBuffer>
  vocab: Uint8Array<ArrayBuffer>
}
export const assetFiles = {
  model: 'reader-' + weights.slice(0, 10) + '.bin',
  wasm: 'runtime-' + runtimeHash.slice(0, 10) + '.bin',
  vocab: 'vocab-' + vocabulary.slice(0, 10) + '.bin',
}
async function unpack(data: Uint8Array<ArrayBuffer>) {
  return new Uint8Array(
    await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  )
}
export async function loadAssets(url: string, read: (file: string) => Promise<Uint8Array<ArrayBuffer>>) {
  const [model, wasm, vocab] = await Promise.all(
    [assetFiles.model, assetFiles.wasm, assetFiles.vocab].map(async (name) => unpack(await read(name))),
  )
  return { url, model, wasm, vocab }
}
