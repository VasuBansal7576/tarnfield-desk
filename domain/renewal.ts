import { type Sheet, type RenewalCheck, usd } from './model'

/** A portfolio total can tie both years while individual premises have moved.
 * Compare on the same physical row. Break ties in spreadsheet order. */
export function comparePeriods(sheet: Sheet | undefined) {
  const periods = sheet?.renewal
  if (!periods || !sheet?.total) return
  const rows = sheet.sites.map((site, i) => {
    const prior = periods.history[i]
    return { site, prior, delta: (site.amount ?? 0) - prior.amount }
  })
  if (rows.some(({ site, prior }) => site.id !== prior.id || site.amount === null)) return
  const changed = rows.filter((r) => r.delta !== 0)
  const pending = changed.length ? changed : rows
  const focus = pending.reduce((a, b) => (Math.abs(b.delta) > Math.abs(a.delta) ? b : a))
  const net = sheet.total - periods.prior.total
  const note = changed.length
    ? (net === 0 ? 'Same total, ' : '') +
      changed.length +
      (changed.length === 1 ? ' location changed' : ' locations changed') +
      '. ' +
      focus.site.address +
      ' ' +
      (focus.delta > 0 ? 'rose' : 'fell') +
      ' by ' +
      usd(Math.abs(focus.delta)) +
      '.'
    : 'The scheduled values at every location are unchanged.'
  return { ...periods, rows, changed, focus, net, note }
}
export const renewalMatches = (sheet: Sheet, check?: RenewalCheck) => {
  if (!sheet.renewal) return !check
  const c = comparePeriods(sheet)
  return Boolean(
    c &&
    check &&
    c.proposed.header === check.header &&
    c.focus.site.cell === check.cell &&
    c.focus.site.amount === check.amount,
  )
}
