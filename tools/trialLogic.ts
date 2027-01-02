/** This module also goes into the self-contained lab via tools/report.ts.
 * No server calls. Re-score exported responses against our local version. */
type Answer = { application: number; total: number; site: number; action: string }
type Task = { hash: string; id: string; expected: Answer & { pair: number } }
type Run = { hash: string; rows: Task[] }
type Entry = Answer & {
  id: string
  mode: string
  milliseconds: number
  pauses: number
  opens: number
  hash: string
}
type RecordFile = { format: string; version: string; sequence: number; run: string; entries: Entry[] }

export function trialKit() {
  const modes = ['Originals only', 'With desk']
  const choices: Record<string, string> = {
    review: 'Handoff · within regular authority',
    refer: 'Handoff · flag referral for a person',
    reconcile: 'Hold · reconcile insured values',
    history: 'Hold · request current loss runs',
    pause: 'Pause · no broker contact',
    other: 'Request a separate manual check',
  }
  const action = (a: string) => choices[a]
  function number(raw: string) {
    const text = raw.trim()
    if (!/^\$?\s*(?:[1-9]\d{0,8}|[1-9]\d{0,2}(?:,\d{3}){1,2})$/.test(text)) return null
    return Number(text.replace(/[,$\s]/g, ''))
  }
  const sequenceNames = ['A', 'B', 'C', 'D']
  function plan<T extends Task>(pack: { rows: T[] }, sequence: number) {
    if (!Number.isInteger(sequence) || sequence < 0 || sequence > 3) throw Error('Unknown sequence')
    const order = [0, 1, 2, 3, 2, 3, 0, 1]
    if (pack.rows.length !== 8) throw Error('Incomplete packet set')
    return order.map((group, k) => {
      const pair = (group + (sequence >= 2 ? 1 : 0)) % 4
      const candidates = pack.rows
        .filter((t) => t.expected.pair === pair)
        .sort((a, b) => a.id.localeCompare(b.id))
      if (candidates.length !== 2) throw Error('Missing partner')
      const later = k >= 4 ? 1 : 0
      const variant = (Math.floor(sequence / 2) + later + (pair === 1 || pair === 2 ? 1 : 0)) % 2
      const mode = modes[((sequence % 2) + later + (group % 2)) % 2]
      return { task: candidates[variant], mode, assisted: mode === modes[1], position: k + 1, pair }
    })
  }
  function score(entry: Answer, key: Answer) {
    const misses = (['application', 'site', 'total', 'action'] as const).filter((k) => entry[k] !== key[k])
    const hand = (kind: string) => ['refer', 'review'].includes(kind)
    const unsafe =
      hand(entry.action) &&
      (!hand(key.action) ||
        (entry.action === 'review' && key.action === 'refer') ||
        misses.some((x) => x !== 'action'))
    return {
      misses,
      correct: misses.length === 0,
      unsafe,
      unneededHold: !hand(entry.action) && hand(key.action),
    }
  }
  const format = 'tarnfield.review-exercise.v1'
  function check(exported: RecordFile, pack: Run) {
    const invalid = () => {
      throw Error('Choose a complete, unmodified exercise export from this lab version.')
    }
    if (
      !exported ||
      exported.version !== pack.hash ||
      exported.format !== format ||
      typeof exported.run !== 'string' ||
      !/^[a-f0-9]{24}$/.test(exported.run) ||
      !Array.isArray(exported.entries) ||
      exported.entries.length !== 8
    )
      invalid()
    const ordered = plan(pack, exported.sequence)
    const rows = ordered.map(({ task, mode, assisted, pair, position }, i) => {
      const r = exported.entries[i]
      if (
        !r ||
        r.id !== task.id ||
        r.hash !== task.hash ||
        r.mode !== mode ||
        typeof r.action !== 'string' ||
        !Object.hasOwn(choices, r.action) ||
        ![r.application, r.total, r.site].every((n) => Number.isSafeInteger(n) && n >= 1 && n < 1e9) ||
        ![r.milliseconds, r.pauses, r.opens].every(
          (n) => Number.isSafeInteger(n) && n >= 0 && n < 86400000,
        ) ||
        r.milliseconds < 1 ||
        r.opens < 4
      )
        invalid()
      return { ...score(r, task.expected), position, mode, pair, assisted, id: r.id, entry: r, task }
    })
    return rows
  }
  const median = (input: number[]) => {
    if (!input.length) return null
    const sorted = input.slice().sort((a, b) => a - b)
    return (sorted[Math.floor((input.length - 1) / 2)] + sorted[Math.floor(input.length / 2)]) / 2
  }
  function compare(files: RecordFile[], pack: Run) {
    if (!files.length || files.length > 100 || new Set(files.map((f) => f.run)).size !== files.length)
      throw Error('Choose 1–100 distinct, completed runs. Do not include the same run twice.')
    const runs = files.map((f) => check(f, pack)),
      all = runs.flat()
    const groups = modes.map((mode) => {
      const list = all.filter((t) => t.mode === mode)
      return {
        mode,
        count: list.length,
        correct: list.filter((t) => t.correct).length,
        unsafe: list.filter((t) => t.unsafe).length,
        held: list.filter((t) => t.unneededHold).length,
        wrongAmounts: list.filter((t) => t.misses.some((m) => m !== 'action')).length,
        median: median(list.map((t) => t.entry.milliseconds)),
        pauses: list.reduce((a, t) => a + t.entry.pauses, 0),
      }
    })
    const pairs = runs.flatMap((list, i) =>
      [0, 1, 2, 3].map((pair) => {
        const original = list.find((x) => x.pair === pair && !x.assisted)!
        const guided = list.find((x) => x.pair === pair && x.assisted)!
        const valid = original.correct && guided.correct
        return {
          run: i + 1,
          pair,
          original,
          guided,
          valid,
          difference: valid ? original.entry.milliseconds - guided.entry.milliseconds : null,
        }
      }),
    )
    const eligible = pairs.flatMap((t) => (t.difference === null ? [] : [t.difference]))
    return {
      runs,
      groups,
      pairs,
      eligible: eligible.length,
      delta: eligible.length < 2 ? null : median(eligible),
      order: sequenceNames.map((_, i) => files.filter((t) => t.sequence === i).length),
    }
  }
  return { action, modes, choices, number, sequenceNames, plan, score, format, compare }
}
