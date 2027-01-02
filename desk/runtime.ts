/** The installed desk uses the Worker. The single-file build installs its own
 * local transport and embedded workers before mounting the same React tree. */
import { loadAssets, type AgentAssets } from '../agent/assets'

type ScanSetup = {
  language: string | { code: string; data: Uint8Array }[]
  workerPath: string
  corePath?: string
  langPath?: string
}
export type DeskRuntime = {
  offline: boolean
  request: (path: string, options?: RequestInit) => Promise<Response>
  pdfWorker: () => Promise<string>
  agentAssets: () => Promise<AgentAssets>
  scanner: () => Promise<ScanSetup>
}
export const runtime: DeskRuntime = {
  offline: false,
  request: (path, options) => fetch(path, options),
  pdfWorker: async () => '/pdf.worker.min.mjs',
  agentAssets: () =>
    loadAssets('/ai/worker.js?v=5.0.1', async (name) => {
      const response = await fetch('/ai/' + name, { credentials: 'omit', signal: AbortSignal.timeout(80000) })
      if (!response.ok) throw Error('Could not load the evidence model.')
      return new Uint8Array(await response.arrayBuffer())
    }),
  scanner: async () => {
    const local = (path: string) => new URL('/scan/' + path, location.origin).href
    return {
      language: 'eng',
      workerPath: local('worker.min.js'),
      corePath: local('tesseract-core-lstm.wasm.js'),
      langPath: local('').replace(/\/$/, ''),
    }
  },
}
