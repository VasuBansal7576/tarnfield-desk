/** Offline inference for an English BERT pair classifier. We only expose scores.
 * Model output never supplies text, numbers, authority or actions to the ledger. */
import * as ort from 'onnxruntime-web/wasm'
import { sha } from '../domain/model'
import { weights, vocabulary, runtimeHash } from './version'

export type Pair = { question: string; passage: string }
export type Rank = (pairs: Pair[]) => Promise<number[]>

/** BasicTokenizer + greedy uncased WordPiece. Do not interpret strings like
 * "[SEP]" in emails as control tokens. Limit work per word and per sequence. */
export function wordPieces(vocab: string) {
  const words = vocab.trimEnd().split(/\r?\n/)
  if (
    words.length !== 30522 ||
    words[0] !== '[PAD]' ||
    words[100] !== '[UNK]' ||
    words[101] !== '[CLS]' ||
    words[102] !== '[SEP]'
  )
    throw Error('Wrong tokenizer')
  const ids = new Map(words.map((word, i) => [word, i]))
  return (text: string, limit: number) => {
    const output: number[] = []
    const normal = text
      .slice(0, 2600)
      .replace(/[\u0000\ufffd]/gu, '')
      .replace(/\s/gu, ' ')
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Mn}/gu, '')
    const parts = normal.replace(/([!-/:-@\[-`{-~\p{P}\p{Script=Han}])/gu, ' $1 ').split(/\s+/u)
    for (const part of parts) {
      if (!part) continue
      const direct = ids.get(part)
      if (direct !== undefined) output.push(direct)
      else if (part.length > 100) output.push(100)
      else {
        let first = 0
        const pieces: number[] = []
        while (first < part.length) {
          let last = part.length,
            match: number | undefined
          while (last > first) {
            match = ids.get((first ? '##' : '') + part.slice(first, last))
            if (match !== undefined) break
            last--
          }
          if (match === undefined) {
            pieces.length = 0
            break
          }
          pieces.push(match)
          first = last
        }
        if (pieces.length) output.push(...pieces)
        else output.push(100)
      }
      if (output.length >= limit) break
    }
    return output.slice(0, limit)
  }
}

export async function loadRanker(assets: { model: Uint8Array; vocab: Uint8Array; wasm: Uint8Array }) {
  if (
    (await sha(assets.model)) !== weights ||
    (await sha(assets.vocab)) !== vocabulary ||
    (await sha(assets.wasm)) !== runtimeHash
  )
    throw Error('Evidence model failed its integrity check.')
  const encode = wordPieces(new TextDecoder().decode(assets.vocab))
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmBinary = assets.wasm
  ort.env.logLevel = 'error'
  const model = await ort.InferenceSession.create(assets.model, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
    executionMode: 'sequential',
  })
  const rank: Rank = async (pairs) => {
    if (pairs.length > 140) throw Error('Too many passages')
    const queries = new Map<string, number[]>()
    const data = pairs
      .map(({ question, passage }, dest) => {
        const left = queries.get(question) ?? encode(question, 60)
        queries.set(question, left)
        const input = [101, ...left, 102, ...encode(passage, 126), 102]
        return { input, split: left.length + 2, dest }
      })
      .sort((a, b) => a.input.length - b.input.length)
    const scores = new Array<number>(pairs.length)
    for (let i = 0; i < data.length; i += 8) {
      const batch = data.slice(i, i + 8)
      const width = batch.at(-1)!.input.length
      const n = batch.length * width
      const ids = new BigInt64Array(n),
        mask = new BigInt64Array(n),
        types = new BigInt64Array(n)
      batch.forEach(({ input, split }, j) => {
        const k = j * width
        ids.set(input.map(BigInt), k)
        mask.fill(BigInt(1), k, k + input.length)
        types.fill(BigInt(1), k + split, k + input.length)
      })
      const make = (x: BigInt64Array) => new ort.Tensor('int64', x, [batch.length, width])
      const feeds = { input_ids: make(ids), attention_mask: make(mask), token_type_ids: make(types) }
      const reply = await model.run(feeds)
      try {
        const values = reply.logits.data
        if (values.length !== batch.length) throw Error('Unexpected score count')
        for (const [j, r] of batch.entries()) {
          const score = Number(values[j])
          if (!Number.isFinite(score)) throw Error('Invalid model score')
          scores[r.dest] = Number(score.toFixed(4))
        }
      } finally {
        for (const t of [...Object.values(feeds), ...Object.values(reply)]) t.dispose()
      }
    }
    return scores
  }
  return { rank, release: () => model.release() }
}
