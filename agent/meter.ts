/** Tab totals only. Never include prompts, identifiers, excerpts or results. */
export type Usage = {
  briefs: number
  searches: number
  comparisons: number
  elapsedMs: number
  failures: number
}
const empty: Usage = { briefs: 0, searches: 0, comparisons: 0, elapsedMs: 0, failures: 0 }
export function readUsage(raw: string | null) {
  const result = { ...empty }
  if (!raw) return result
  try {
    const value = JSON.parse(raw)
    for (const key of Object.keys(empty) as (keyof Usage)[]) {
      if (!Number.isSafeInteger(value[key]) || value[key] < 0) return { ...empty }
      result[key] = value[key]
    }
  } catch {
    return { ...empty }
  }
  return result
}
export function countRun(
  previous: Usage,
  run?: { search: boolean; elapsed: number; compared: number },
): Usage {
  return run
    ? {
        briefs: previous.briefs + Number(!run.search),
        searches: previous.searches + Number(run.search),
        comparisons: previous.comparisons + run.compared,
        elapsedMs: previous.elapsedMs + run.elapsed,
        failures: previous.failures,
      }
    : { ...previous, failures: previous.failures + 1 }
}
