import type { FactRow } from './brief'
import type { Writer } from './model'
export type Pair = { old: string; current: string }
export type ReviewPlan = {
  revision: number
  basis: string
  pairs: Pair[]
  line: { id: string; text: string }
  reason: string
  changes: FactRow[]
  scope: boolean
  amount: number
  gl: number | null
  minimum: Writer
  recommendation: string
  exceptions: string[]
  locations: number
  note: string
}
export const reviewUrl = (id: string, revision: number, seat?: string | null) =>
  '/api/desk?' + new URLSearchParams({ review: id, rev: String(revision), ...(seat ? { seat } : {}) })
