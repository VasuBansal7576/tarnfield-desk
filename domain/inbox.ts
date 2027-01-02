/** Shared limits for one preview. Each applied message gets its own revision. */
export const MAIL_COUNT = 10
export const MAIL_BYTES = 3_000_000
export type Arrival = {
  slot: number
  subject: string
  sender: string
  route: 'new' | 'reply' | 'duplicate' | 'review'
  reason: string
  caseId?: string
  revision?: number
  withdraws?: boolean
  saved?: boolean
  uncertain?: boolean
}
export type MailPlan = {
  key: string
  applied: boolean
  rows: Arrival[]
}
export function canImport(row: Arrival) {
  return row.route === 'new' || row.route === 'reply'
}
