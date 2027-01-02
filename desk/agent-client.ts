import { runtime } from './runtime'
import type { Packet } from '../agent/evidence'
import { toolNames, type Tool, type Investigation } from '../agent/investigate'

let port: Worker | undefined
let queue: Promise<void> = Promise.resolve()
let sequence = 0
type Reading =
  | { type: 'result'; result: Investigation; id: number }
  | { type: 'step'; tool: Tool; id: number }
  | { type: 'error'; message: string; id: number }
type Status = (text: string) => void
function disconnect() {
  port?.terminate()
  port = undefined
}
async function connect(update: Status) {
  if (port) return port
  update(runtime.offline ? 'Unpacking the local model…' : 'Loading the 21 MB reader on this device…')
  const { url, model, wasm, vocab } = await runtime.agentAssets()
  const worker = new Worker(url, { name: 'Tarnfield • evidence reader' })
  port = worker
  update('Verifying model and starting inference…')
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Reader startup timed out.')), 45000)
    worker.onerror = () => {
      clearTimeout(timer)
      reject(Error('This browser could not start the local model.'))
    }
    worker.onmessage = ({ data }) => {
      clearTimeout(timer)
      if (data.type === 'ready') resolve()
      else
        reject(
          Error(
            'The reader could not start. Check that WebAssembly is available. ' +
              String(data.message || '').slice(0, 160),
          ),
        )
    }
    worker.postMessage({ type: 'load', model, vocab, wasm }, [model.buffer, vocab.buffer, wasm.buffer])
  })
  return worker
}

// One WASM session per tab. Only the weights stay live between calls.
// A cancelled job may finish, but its result never reaches the next file.
export function runReview(packet: Packet, question: string, signal: AbortSignal, status: Status) {
  const update = (s: string) => {
    if (!signal.aborted) status(s)
  }
  const next = queue.then(async () => {
    signal.throwIfAborted()
    if (!packet.passages.length) throw Error('There is no readable evidence yet. Check the original files.')
    try {
      const worker = await connect(update)
      signal.throwIfAborted()
      const id = ++sequence
      return await new Promise<Investigation>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('The reader timed out. Try a smaller file.')), 90000)
        worker.onerror = () => {
          clearTimeout(timer)
          reject(Error('The local reader stopped. Try again.'))
        }
        worker.onmessage = ({ data }: MessageEvent<Reading>) => {
          if (data.id !== id) return
          if (data.type === 'step') {
            update(toolNames[data.tool] + '…')
            return
          }
          clearTimeout(timer)
          worker.onmessage = null
          worker.onerror = null
          if (data.type === 'result') resolve(data.result)
          else reject(Error(data.message))
        }
        worker.postMessage({ type: 'run', id, packet, question })
      })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) disconnect()
      throw error
    }
  })
  queue = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}
