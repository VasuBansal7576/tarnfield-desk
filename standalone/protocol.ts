export type LocalCall = {
  url: string
  method: 'GET' | 'POST'
  body?: string
  // Identifies this copy across role tabs. Never includes the local path.
  workspace: string
  id: number
}
export type LocalReply = {
  id: number
  status: number
  headers: [string, string][]
  body: ArrayBuffer
}
