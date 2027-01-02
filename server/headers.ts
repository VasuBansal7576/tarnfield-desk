import { type Cell, type PeriodColumn, requireThat } from '../domain/model'

const short: Record<string, string[]> = {
  Site: [
    'Location',
    'Site ID',
    'Loc #',
    'Location ID',
    'Location No.',
    'Loc No',
    'Location #',
    'Site no.',
    'Property ID',
    'Loc ID',
    'Loc',
    'Site #',
  ],
  'Street and city': [
    'Location address',
    'Street address',
    'Property address',
    'Risk address',
    'Full address',
    'Premises address',
    'Address',
    'Location street / city',
    'Street / city',
  ],
  State: ['ST', 'Risk state', 'Location state', 'State code', 'US state'],
  Construction: [
    'Building type',
    'Const.',
    'Construction type',
    'Building construction',
    'Construction class',
    'Structure type',
    'Construction code',
  ],
  'Insured value': [
    'Location TIV',
    'Property value',
    'Total insured value',
    'Total insured value (USD)',
    'Total insurable value',
    'Insured values',
    'TIV',
    'TIV USD',
    'TIV (USD)',
    'Insured amount',
    'Location total',
    'Replacement cost (USD)',
    'Site TIV',
    'Insured value (USD)',
  ],
}
const long: Record<string, string[]> = {
  'Loc / bldg': ['Location / Building', 'Loc / building', 'Loc/Bldg'],
  'Risk address': ['Location address', 'Address', 'Property address'],
  ST: ['State', 'Risk state'],
  Construction: short.Construction,
  Building: ['Building value', 'Building limit'],
  Contents: ['BPP', 'Contents value', 'Contents limit'],
  'Business income': ['BI', 'BI limit', 'Business income value'],
  'Location total': ['TIV', 'Location TIV', 'Total insured value'],
  'Included?': ['In scope?', 'Include?'],
  Use: ['Occupancy', 'Building use'],
}
const norm = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[:.\s]+$/, '')
    .replace(/\s+/g, ' ')
const makeColumns = (spec: Record<string, string[]>) =>
  new Map(Object.entries(spec).flatMap(([k, aliases]) => [k, ...aliases].map((v) => [norm(v), k])))
const formats = [short, long].map((spec) => ({
  labels: makeColumns(spec),
  required: Object.keys(spec),
  hasParts: spec === long,
}))

type Pair = { prior: PeriodColumn; proposed: PeriodColumn }
// Two independent yearly columns. Neither column order nor equality to the
// application amount identifies the active period. Verify term again in analysis.
function renewalPair(named: Cell[]): Pair | undefined {
  if (named.length !== 6) return
  const years = named
    .flatMap((c) => {
      const v = norm(c.value).replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()
      const parts = v.split(' ').filter((w) => /^20\d\d$/.test(w))
      if (parts.length !== 1) return []
      const remainder = v.split(' ').filter((w) => w !== parts[0])
      const markers = remainingTags(remainder)
      const name = remainder.filter((w) => !markers.includes(w)).join(' ')
      if (
        markers.length > 1 ||
        !['tiv', 'insured value', 'total insured value', 'location tiv', 'total insurable value'].includes(
          name,
        )
      )
        return []
      return [{ year: Number(parts[0]), title: c.value, header: c.r }]
    })
    .sort((a, b) => a.year - b.year)
  if (years.length !== 2) return
  const [prior, proposed] = years
  requireThat(
    prior.year + 1 === proposed.year &&
      !/\b(?:renewal|proposed|requested)\b/i.test(prior.title) &&
      !/\b(?:prior|expiring|previous)\b/i.test(proposed.title),
    'The year labels conflict. Request consecutive terms with a clear renewal column.',
  )
  return { prior, proposed }
}
function remainingTags(words: string[]) {
  return words.filter((w) =>
    ['expiring', 'prior', 'previous', 'renewal', 'proposed', 'requested'].includes(w),
  )
}

/** Recognize labels, never assume column positions or silently discard a column.
 * Reference the literal source cells, even if the table starts in a different place.
 */
export function scheduleHeader(rows: Cell[][]) {
  const matches = rows.flatMap((row, y) =>
    formats.flatMap(({ labels, required, hasParts }) => {
      const named = row.filter((c) => c?.value)
      if (named.some((c) => c.formula)) return []
      const renewal = hasParts ? undefined : renewalPair(named)
      if (named.length !== required.length + (renewal ? 1 : 0)) return []
      const cols = new Map(
        named.map((c) => [
          renewal?.proposed.header === c.r
            ? 'Insured value'
            : renewal?.prior.header === c.r
              ? 'Prior period value'
              : labels.get(norm(c.value)),
          c.r[0],
        ]),
      )
      if (renewal && !cols.has('Prior period value')) return []
      if (required.some((k) => !cols.has(k))) return []
      return [
        {
          index: y,
          renewal,
          hasParts,
          col: (label: string) => cols.get(label)!,
          width: row.length,
          columns: new Set(cols.values()),
        },
      ]
    }),
  )
  requireThat(
    matches.length === 1,
    'Use one location table with site, address, state, construction and insured value columns. Check any competing or additional columns.',
  )
  const match = matches[0]
  const metadata = rows.slice(0, match.index).flatMap((r) => r.filter((c) => c?.value))
  const all = metadata.map((x) => x.value).join(' | ')
  const byRef = (ref: string) => metadata.find((c) => c.r === ref)?.value || ''
  const a1 = byRef('A1'),
    a2 = byRef('A2')
  const names = metadata.flatMap((c) => {
    const title = c.value.match(/^(?:named insured|insured|applicant|legal name)\s*:\s*(.+)$/i)
    if (title) return [title[1].trim()]
    if (/^(?:named insured|insured|applicant|legal name):?$/i.test(c.value))
      return [byRef(String.fromCharCode(c.r.charCodeAt(0) + 1) + c.r.slice(1))]
    return []
  })
  if (/\s+\/\s+/.test(a1) && !/^(?:named insured|insured|applicant|currency)\b/i.test(a1))
    names.push(a1.split(/\s+\/\s+/)[0].trim())
  requireThat(
    names.length && names[0] && names.every((x) => norm(x) === norm(names[0])),
    'Include a single named insured above the table.',
  )
  const unknownUnit = /\b(?:CAD|AUD|EUR|GBP|JPY|NZD|CHF|millions?|billions?|USD\s*m{1,2})\b|[£€¥]/i.test(all)
  const scaled = /\b(?:thousands?|000s|USD\s*['’]?000|USD\s*k)\b/i.test(all)
  const units = metadata.filter((c) => /(?:^|\s|:)USD\b/i.test(c.value))
  const headerUnit = rows[match.index].some((c) => /\bUSD\b/i.test(c?.value))
  const explicitScale =
    /\b(?:USD (?:in )?thousands?|USD\s*\(?['’]?000s?\)?|in thousands of USD|USD\s+k)\b/i.test(all)
  const whole =
    /\bwhole USD\b/i.test(all) ||
    metadata.some((c) => /^(?:currency\s*:\s*)?(?:USD|USD \(whole dollars\))$/i.test(c.value))
  const ordinary =
    whole ||
    /\/\s*USD\s*\//.test(a2) ||
    headerUnit ||
    /\b(?:amounts|figures|values)\s+(?:in )?USD\b/i.test(all)
  requireThat(
    !unknownUnit &&
      (scaled ? explicitScale && !whole && !headerUnit : ordinary) &&
      (units.length || headerUnit),
    'Confirm currency and scale. Label the amounts in whole USD or USD thousands.',
  )
  requireThat(
    !metadata.some(
      (c) =>
        /\b(?:omit|exclude|remove|disregard|do not include|not included|pending|except|see email|prior term only|ignore|do not use)\b/i.test(
          c.value,
        ) || c.formula,
    ),
    'An instruction above the table needs manual review.',
  )
  return { ...match, insured: names[0], scale: scaled ? 1000 : 1 }
}

export function supportedSum(formula: string | undefined, from: string, to: string) {
  return formula?.toUpperCase().replace(/\s+/g, '').replace(/\$/g, '') === '=SUM(' + from + ':' + to + ')'
}
