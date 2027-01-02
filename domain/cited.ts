import type { Brief, FactRow } from './brief'
import { requireThat, type Verification } from './model'

export type CitedFact = FactRow & { id: string }

/** A reviewer can point to a row, never supply its wording, file or coordinates.
 * Row numbers are meaningful only together with this particular verified basis. */
export function citeOptions(brief: Brief): CitedFact[] {
  const indexed = (prefix: string, rows: FactRow[], title = '') =>
    rows.map((row, i) => ({ ...row, id: prefix + '-' + i, label: title + row.label }))
  return [
    { id: 'total', label: 'Verified total', values: brief.total },
    ...indexed(
      'exception',
      brief.exceptions.map((c) => ({ label: 'Guide exception', values: [c] })),
    ),
    ...indexed('claims', brief.losses, 'Claims · '),
    ...indexed('change', brief.changes, 'Change · '),
    ...indexed('site', brief.sites),
    { id: 'broker', label: 'Broker instruction', values: [brief.email] },
    ...indexed('risk', brief.profile),
  ]
}
export function factsForDecision(verified: Verification, selection: { basis: string; ids: string[] }) {
  requireThat(
    verified.brief && verified.basis === selection.basis,
    'Review these citations against the latest handoff.',
    409,
  )
  const options = new Map(citeOptions(verified.brief).map((row) => [row.id, row]))
  requireThat(
    selection.ids.length > 0 && new Set(selection.ids).size === selection.ids.length,
    'Choose each source once.',
  )
  return selection.ids.map((id) => {
    const row = options.get(id)
    requireThat(row, 'Cite a fact in the current decision brief.')
    return row
  })
}
