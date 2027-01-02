import { type Component, type Edit } from '../domain/model'
import { locationMatches, type Sentence } from '../domain/instructions'
type Place = { site: string; address: string }
type Result = { edits: Edit[]; lines: string[] }
type Anchor = { sites: Place[]; id: string }
const abbreviations: Record<string, string> = {
  avenue: 'ave',
  street: 'st',
  road: 'rd',
  lane: 'ln',
  boulevard: 'blvd',
  way: 'way',
  place: 'pl',
  square: 'sq',
  court: 'ct',
  parkway: 'pkwy',
  drive: 'dr',
  highway: 'hwy',
  terrace: 'ter',
}
const normalized = (text: string) =>
  ' ' +
  text
    .toLowerCase()
    .replace(/[^\da-z]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => abbreviations[w] ?? w)
    .join(' ') +
  ' '
const common =
  /^(?:main|first|second|new|west|north|east|south|station|market|park|lake|high|front|building|store|shop|unit|old|annex|school|spring|water|wood)$/
export function locationsIn(text: string, locations: Place[]) {
  const line = normalized(text)
  // Suites sharing a street number need a named unit. Prefer an explicit
  // street + unit over a loose street or city match.
  const named = locations.filter((l) => {
    const unit = normalized(l.address.split(',')[0])
      .trim()
      .match(
        /^(\d+)\s+(.+?)\s+(?:rd|st|ln|blvd|ave|pkwy|ct|pl|hwy|way)\s+(building|bay|suite|unit)\s+([a-z0-9]+)$/,
      )
    if (!unit) return false
    const [, number, street, type, id] = unit
    const address = line.includes(' ' + number + ' ' + street + ' ') || line.includes(' ' + street + ' ')
    const label =
      line.includes(' ' + type + ' ' + id + ' ') ||
      (line.includes(' ' + type + ' ') &&
        line.includes(' ' + number + ' ' + street + ' ') &&
        line.includes(' is ' + id + ' '))
    return address && label
  })
  const multiple =
    /\b(?:both|each|all locations|and (?:the )?(?:\d+|site|unit|suite|building|bay|location)|from .+ to)\b/i.test(
      text,
    )
  if (named.length && !multiple) return named
  const byNumber = locations.filter((l) => {
    const street = normalized(l.address.split(',')[0]).trim()
    const number = street.match(/^(\d+) /)?.[1]
    if (!number) return false
    const base = street.replace(/ (?:ave|st|rd|ln|blvd|way|pl|sq|ct|pkwy|dr|hwy|ter)$/, '')
    return line.includes(' ' + base + ' ') || line.includes(' ' + street + ' ')
  })
  if (byNumber.length === 1 && !multiple) return byNumber
  if (multiple && byNumber.length > 1) return byNumber
  const full = locations.filter((l) => {
    const street = normalized(l.address.split(',')[0]).trim()
    const withoutNumber = street.replace(/^\d+\s+/, '')
    const core = withoutNumber.replace(/ (?:ave|st|rd|ln|blvd|way|pl|sq|ct|pkwy|dr|hwy|ter)$/, '')
    const number = street.match(/^(\d+)\s+/)?.[1]
    return (
      line.includes(' ' + street + ' ') ||
      (withoutNumber.length > 3 && line.includes(' ' + withoutNumber + ' ')) ||
      (((core.length >= 4 && !common.test(core)) ||
        (core.length >= 3 && line.includes(' at ' + core + ' '))) &&
        line.includes(' ' + core + ' ')) ||
      (number && line.includes(' ' + number + ' ' + core + ' ')) ||
      (number && new RegExp('(?:number\\s+|#\\s*)' + number + '\\b', 'i').test(text))
    )
  })
  if (full.length === 1) return full
  if (full.length > 1) {
    const exact = full.filter((l) => line.includes(normalized(l.address.split(',')[0])))
    if (exact.length && (!multiple || exact.length === full.length)) return exact
    const city = full.filter((l) => {
      const town = l.address
        .split(',')
        .at(-1)
        ?.trim()
        .replace(/\s+[A-Z]{2}$/, '')
      return town && line.includes(normalized(town)) && !line.includes(' not' + normalized(town))
    })
    return city.length ? city : full
  }
  return locationMatches(text, locations)
}
const controls = [
  [/\b(?:bldg|buildings?|structures?|walls|roof)\b/i, 'building'],
  [/\b(?:contents?|bpp|stock|inventory|equipment)\b/i, 'contents'],
  [/\b(?:income|BI|earnings|business interruption|profits|rents?)\b/i, 'income'],
] as const
const remove =
  /\b(?:los(?:e|ing) (?:the |all |our )?(?:entire |all )?(?:stock|contents|building|income|bpp|bi)|(?:not renewing|no renewal) (?:is|at|for|there)|(?:is |are )?coming off|go(?:es)? altogether|everything (?:there )?goes|(?:building|bldg|contents|stock|income|BI|BPP) (?:out|off|over to another policy)|off \((?:all|everything|all interests)(?=\))|(?:no longer|don['’]t) need (?:business income|contents|building coverage)|delete|delet(?:ed|ing)|drop|remove[ds]?|omit|exclud(?:e|es|ing)|scratch|take (?:off|out) (?:(?:only|just) )?(?:the |that |our )?(?:physical )?(?:bldg|building|structure|property|income|business|bi|bpp|stock|contents|site|location)\b|take .{1,80}?(?:off|out)|leave .{1,80}?(?:off|out)|comes? off|goes? (?:altogether|in (?:its|their) entirety)|go(?:es)? off|is out|off (?:in full|entirely|altogether|property)|placed elsewhere|no .{1,45} cover from)\b/i
const revise =
  /\b(?:bump|increases?|increasing|raise|raising|reduce[ds]?|reducing|decrease|decreasing|halve|double|cut|revise|replace .{0,55} (?:limit|cover) with|go up|extra \$|higher than|lower than|needs (?:more|less)|(?:increas|reduc)ing|(?:new|additional) \$[\d,.]+[mk]? (?:is |for )?(?:the )?(?:building|contents|income)|(?:limit|value) [+-]\$\d[\d,.]*[mk]?|(?:change|correction) [^.!?]{0,32}additional (?:contents|income|building))\b/i
const add =
  /\b(?:add|include)\s+(?:(?:a |an |the )?(?:third|second|fourth|fifth|another) (?:location|site|building)|\d{1,6} [a-z ]+, .{1,28} (?:for|with) (?:all |full )?property)\b|\b(?:add|include|put|acquire[ds]?)\b.{0,60}\b(?:new|extra|additional)\b|\b(?:new|additional)\b.{0,70}\b(?:add|place on|include)\b/i
const ambiguous =
  /\b(?:if|unless|might|could be|not sure|can['’]t tell|uncertain|whether|may (?:have|be|come|release|drop|sell)|probably|not decided|depends|subject to|pending confirmation|disputes?|opposite information|no final answer)\b/i
const exclusion =
  /\b(?:do not|don['’]t|never|no need to|not to|not|won['’]t|can['’]t)\s+(?:ever\s+)?(?:drop|remove|exclude|take|increase|reduce|omit|delete|add)\b/i
const irrelevant =
  /\b(?:mailing list|contact list|invoice distribution|paper invoices|billing address|another client|separate submission|last year|prior policy|next year|illustration|alternative only|alternate only|option only)\b/i
const clauses = (line: string) =>
  line.split(
    /[;!]|\.\s+(?=[A-Z])|,\s*(?:and |but )?(?=(?:please |then )?(?:drop|delete|remove|add|reduce|increase|cut|leave|keep|raise|retain|take|taking)\b)|\s+(?:and|but|so)\s+(?=(?:please )?(?:increase|drop|reduce|keep|leave|remove|add|retain|revise|bump|take|delete|reducing|increasing)\b)/i,
  )
const unrelated = /\b(?:auto|liability|GL|premium|deductible|sales|limit on (?:vehicles|workers))\b/i

/** Reject a referenced action if it is speculative, linked to an old
 * instruction or says the opposite. Addresses alone do not support edits. */
export function supportsAction(kind: Edit['action'], quote: string) {
  if (
    ambiguous.test(quote) ||
    exclusion.test(quote) ||
    irrelevant.test(quote) ||
    /\b(?:hypothetical|option|example|disregard|ignore|not a request|not requesting|do not change|unchanged|as filed|still covered)\b/i.test(
      quote,
    )
  )
    return false
  if (kind === 'add')
    return (
      add.test(quote) ||
      /\b(?:include|add|insure)\b.{0,60}\b(?:site|location|premises|store|warehouse|building|annex)\b/i.test(
        quote,
      )
    )
  if (kind === 'remove')
    return (
      remove.test(quote) ||
      /\b(?:sold|no (?:further )?coverage|no longer .{0,20}(?:interest|coverage)|withdraw (?:coverage|cover)|insured elsewhere|not renewing|(?:landlord|buyer) (?:insures|covers))\b/i.test(
        quote,
      )
    )
  return (
    revise.test(quote) ||
    /\b(?:correct|update|replace|change|different|adjust|raise|reallocate|transfer|swap|instead of|rather than)\b/i.test(
      quote,
    )
  )
}
/** A transfer changes both rows even when the grand total is fixed. A
 * single reference or a conditional direction cannot identify both ends. */
function allocation(clause: string, places: Place[]): Edit[] | undefined {
  if (
    !/\b(?:move|shift|transfer|reallocate|swap(?:ped)?)\b/i.test(clause) ||
    !/\b(?:limits?|values?|amounts?|insurance|cover|contents? transfer|stock transfer)\b/i.test(clause)
  )
    return
  const parts = controls.filter(([re]) => re.test(clause))
  if (
    parts.length !== 1 ||
    /\b(?:if|not|don't|keep|only|exclude|remove|leave|add|possibly|may|might)\b/i.test(clause)
  )
    return
  let found: Place[] = []
  const movement = clause.match(/\bfrom (.+?) to (.+)/i)
  if (movement) {
    const dests = movement.slice(1).map((fragment) => {
      const matches = locationsIn(fragment, places)
      if (matches.length) return matches
      const unit = normalized(fragment).match(/ (bay|suite|unit|building) ([a-z\d]+) /)
      return unit ? places.filter((p) => normalized(p.address).includes(unit[0])) : []
    })
    if (dests.every((t) => t.length === 1)) found = dests.flat()
  } else if (/\bswapped\b/i.test(clause)) {
    const pair = clause.match(/\b(\d+) and (\d+) ([A-Za-z ]+?) (?:have been |are |were )?swapped/i)
    if (pair) found = pair.slice(1, 3).flatMap((n) => locationsIn(n + ' ' + pair[3], places))
  }
  if (found.length === 2 && found[0].site !== found[1].site)
    return found.map((p) => ({ action: 'revise', site: p.site, component: parts[0][1] }))
}
/** Only propose edits for commands anchored to actual locations. Never calculate
 * a premium or a change in insured value here. Mixed or unresolved commands
 * stay with the conservative checks. */
export function explicitEdits(input: Sentence[], places: Place[]): Result | null {
  const body = input
    .filter((l) => !l.id.endsWith('.S'))
    .map((l) => l.text)
    .join(' ')
  if (
    ambiguous.test(
      body.replace(
        /(?:call|contact|forward|send|re[- ]?send)\b[^.!?]{0,36}\bif (?:needed|you need|helpful)\b/gi,
        '',
      ),
    ) ||
    (/\b(?:except|unless|if|alternate|instead|but|or)\b/i.test(body) && exclusion.test(body)) ||
    (/\b(?:higher|lower)\s+than\b/i.test(body) && !controls.some(([re]) => re.test(body)))
  )
    return null
  const out: Edit[] = [],
    ids = new Set<string>()
  let context: Anchor | undefined
  const aliases = new Map<string, Anchor>()
  for (const line of input) {
    const subject = line.id.endsWith('.S')
    if (subject && out.length) continue
    if (subject) context = undefined
    for (const item of line.text.matchAll(
      /\b(?:the )?(annex|main store|warehouse|depot|office) (?:is|means|refers to) (\d+ [A-Za-z ]+)/gi,
    )) {
      const sites = locationsIn(item[2], places)
      if (sites.length === 1) aliases.set(item[1].toLowerCase(), { id: line.id, sites })
    }
    for (const raw of clauses(line.text)) {
      const clause = raw
        .trim()
        .replace(
          /,\s*(?:(?:property |physical )?(?:stock|contents|income|structure|earnings|building|lost income|bpp|business income)(?: and |, )?){1,4}\s*(?:remain|stay|continue|remain on|are retained)\b.*$/i,
          '',
        )
        .replace(/,\s*not\s+(?:bpp|bi|contents|building|income)\s*,/gi, ',')
        .replace(/,\s*(?:keeping|retaining|leaving)\s+.+$/i, '')
        .replace(/,\s*not the (?:account|submission|file)\.?$/i, '')
        .replace(/\b(?:keep|leave) .{0,48}(?:here|as is|there|intact),\s*(?=take|remove|delete)/i, '')
        .replace(
          /,\s*(?:the )?(?:stock|contents?|income|buildings?|business income)(?:\s+and\s+(?:the )?(?:stock|contents?|income|buildings?|business income))?\s+(?:stays?|remains?|are retained)\b.*$/i,
          '',
        )
      if (
        !clause ||
        /\b(?:replaces|supersedes|cancels|rescinds|withdraws) (?:my|the|our) (?:earlier |previous |old )?(?:instruction|request|message)\b/i.test(
          clause,
        ) ||
        irrelevant.test(clause) ||
        unrelated.test(clause) ||
        ambiguous.test(clause) ||
        exclusion.test(clause)
      )
        continue
      let here = locationsIn(clause, places)
      if (!here.length && !subject) {
        const names = [...aliases].filter(([name]) => normalized(clause).includes(' ' + name + ' '))
        if (names.length === 1 && !/\b(?:other|another|new)\b/i.test(clause)) here = names[0][1].sites
      }
      if (here.length) context = { sites: here, id: line.id }
      const both = allocation(clause, places)
      if (both) {
        if (out.length) return null
        out.push(...both)
        ids.add(line.id)
        continue
      }
      const action =
        (add.test(clause) ||
          (/\badd\b.{0,33}\b(?:contents|stock|income|building)\b.{0,21}\bat \d+\b/i.test(clause) &&
            /\bnew (?:annex|address|space|location|site)/i.test(line.text))) &&
        !(
          /\bnew (?:period|term|year|renewal|placement)\b/i.test(clause) &&
          !/\b(?:add|additional|acquir\w+)\b/i.test(clause)
        )
          ? 'add'
          : revise.test(clause)
            ? 'revise'
            : remove.test(clause)
              ? 'remove'
              : null
      if (!action) continue
      if (
        /\b(?:building|stock|contents|income|bpp|bi)\s+(?:stay|remain|kept|unchanged)|\b(?:leave|keep|retain)\b(?!.*(?:off|out)\b)/i.test(
          clause,
        ) &&
        !/\b(?:increase|reduce|raise|cut)\b/i.test(clause)
      )
        return null
      if (
        action === 'remove' &&
        /\b(?:old|prior|expired|previous|duplicate|version|spreadsheet tab|history|loss run)\b/i.test(clause)
      )
        return null
      const targets = action === 'add' ? [{ site: 'new', address: '' }] : context?.sites
      if (!targets?.length) return null
      if (
        targets.length > 1 &&
        !/\b(?:all|both|each|and)\b/i.test(clause) &&
        !(context && /\b(?:those|both|each)\b/i.test(line.text))
      )
        return null
      if (targets.length > 1 && action !== 'remove') return null
      if (
        !here.length &&
        action !== 'add' &&
        context?.id !== line.id &&
        !/\b(?:there|that|its|it|those)\b/i.test(clause)
      )
        return null
      const substance = clause
        .replace(/\bbuilding [a-z]\b/gi, 'location')
        .replace(/\b(?:the )?building to remove\b.+\ball interests\b/i, 'location')
      const parts: Component[] = controls.filter(([re]) => re.test(substance)).map(([, name]) => name)
      if (
        action === 'remove' &&
        /\b(?:except|excluding|apart from|but not|not the|other than)\b/i.test(clause)
      )
        return null
      if (!parts.length && action === 'revise' && context?.id === line.id) {
        const named = controls.filter(([re]) => re.test(line.text))
        if (named.length === 1) parts.push(named[0][1])
      }
      if (!parts.length) parts.push('whole')
      if (
        action === 'revise' &&
        parts[0] === 'whole' &&
        !/\b(?:property|value|limit|replacement cost|tiv)\b/i.test(clause)
      )
        return null
      if (!here.length && action !== 'add' && context && !locationsIn(line.text, places).length)
        ids.add(context.id)
      for (const target of targets)
        for (const component of parts) {
          const overlap = out.find(
            (o) =>
              o.site === target.site &&
              (o.component === component || component === 'whole' || o.component === 'whole'),
          )
          if (overlap) {
            if (overlap.action !== action || overlap.component !== component) return null
            continue
          }
          out.push({ site: target.site, component, action })
        }
      ids.add(line.id)
    }
  }
  return out.length && out.length <= 12 && ids.size <= 6 ? { edits: out, lines: [...ids] } : null
}
