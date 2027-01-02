import { useSyncExternalStore } from 'react'
import { countRun, readUsage } from '../agent/meter'
import type { Investigation } from '../agent/investigate'
const updates = 'tarnfield-local-runs'
const key = (run: string) => updates + ':' + run
const memory = new Map<string, string>()
function stored(run: string) {
  if (memory.has(run)) return memory.get(run)!
  try {
    return sessionStorage.getItem(key(run))
  } catch {
    return null
  }
}
export function recordRun(run: string, result?: Investigation) {
  const prior = readUsage(stored(run))
  const totals = countRun(
    prior,
    result
      ? {
          search: !!result.journal.question,
          elapsed: result.journal.elapsed,
          compared: result.steps.reduce((n, t) => n + t.compared, 0),
        }
      : undefined,
  )
  const payload = JSON.stringify(totals)
  memory.set(run, payload)
  try {
    sessionStorage.setItem(key(run), payload)
  } catch {
    /* Fall back to this page’s memory. */
  }
  window.dispatchEvent(new Event(updates))
}
function subscribe(listener: () => void) {
  window.addEventListener(updates, listener)
  return () => window.removeEventListener(updates, listener)
}
export function useLocalUsage(run: string) {
  return readUsage(
    useSyncExternalStore(
      subscribe,
      () => stored(run),
      () => null,
    ),
  )
}
