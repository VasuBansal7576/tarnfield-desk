import { loadRanker } from './ranker'
import { investigate } from './investigate'
import type { Packet } from './evidence'

type Job = { type: 'run'; id: number; packet: Packet; question: string }
type Init = { type: 'load'; model: Uint8Array; vocab: Uint8Array; wasm: Uint8Array }
let model: Awaited<ReturnType<typeof loadRanker>>
let running: Job | undefined
self.onmessage = async (event: MessageEvent<Job | Init>) => {
  const data = event.data
  if (data.type === 'load') {
    try {
      model = await loadRanker(data)
      self.postMessage({ type: 'ready' })
    } catch (e) {
      self.postMessage({ type: 'loadError', message: e instanceof Error ? e.message : 'Model load failed.' })
    }
    return
  }
  if (running || !model) {
    self.postMessage({ type: 'error', id: data.id, message: 'The reader is busy.' })
    return
  }
  running = data
  try {
    const result = await investigate(data.packet, data.question, model.rank, (tool) =>
      self.postMessage({ id: data.id, type: 'step', tool }),
    )
    self.postMessage({ type: 'result', id: data.id, result })
  } catch (e) {
    self.postMessage({
      type: 'error',
      id: data.id,
      message: e instanceof Error ? e.message : 'Could not read this case.',
    })
  } finally {
    running = undefined
  }
}
