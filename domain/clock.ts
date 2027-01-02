/** Demo rules use Eastern dates. Holidays and broker-specific SLAs are unknown. */
export const FOLLOW_UP_DAYS = 2
const day = 86_400_000
const east = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export function calendarDay(t: number) {
  const parts = east.formatToParts(t)
  const part = (key: string) => Number(parts.find((p) => p.type === key)?.value)
  return Date.UTC(part('year'), part('month') - 1, part('day')) / day
}
const weekday = (d: number) => ![0, 6].includes(new Date(d * day).getUTCDay())
export function followUpDay(start: number) {
  let d = calendarDay(start),
    remaining = FOLLOW_UP_DAYS
  while (remaining > 0) {
    d++
    if (weekday(d)) remaining--
  }
  return d
}
export const dayLabel = (d: number) =>
  new Date(d * day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export function weekdaysBetween(start: number, end: number) {
  if (end <= start) return 0
  const weeks = Math.floor((end - start) / 7)
  let work = weeks * 5
  for (let d = start + weeks * 7 + 1; d <= end; d++) if (weekday(d)) work++
  return work
}
export function since(start: number, end: number) {
  const hours = Math.max(0, (end - start) / 3_600_000)
  return hours >= 24
    ? Math.floor(hours / 24) + 'd'
    : hours >= 1
      ? Math.floor(hours) + 'h'
      : hours >= 1 / 60
        ? Math.floor(hours * 60) + 'm'
        : '<1m'
}
export function effectiveDay(term?: string) {
  const iso = term?.match(/^(\d{4})-(\d{2})-(\d{2})\b/),
    us = term?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/)
  if (!iso && !us) return Infinity
  const [y, m, d] = iso
    ? iso.slice(1).map(Number)
    : [Number(us![3].length === 2 ? '20' + us![3] : us![3]), Number(us![1]), Number(us![2])]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCMonth() + 1 !== m || date.getUTCDate() !== d) return Infinity
  return date.getTime() / day
}
