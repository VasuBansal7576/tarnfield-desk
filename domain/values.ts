import { current, lines, type Submission, type Source, type Site, type Message } from './model'
import { authored, locationMatches, inherited } from './instructions'

export type ValueNotice = {
  turn: number
  line: string
  text: string
  address?: string
  filed: number
  requested: number
  source: Source
  previous: number
  proposed: number
  needs: ('application' | 'schedule')[]
  comparing: boolean
  superseded?: boolean
}
const price =
  /(?:\$\s*|\bUSD\s+)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,6}))?(?:\s*(million|thousand|mm|m|k))?(?![\d\w]|[,.]\d)/gi
/** Canonicalize explicit USD suffixes for arithmetic only. The evidence and
 * stored line remain verbatim, including the street and currency. */
export function dollarsIn(text: string) {
  return text.replace(
    /(?<![$£€¥\d.,])\b(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,6})?(\s*(?:million|thousand|mm|m|k))?\s+(?:USD|US dollars?)\b/gi,
    (_all, integer, decimals, scale) => '$' + integer + (decimals ?? '') + (scale ?? ''),
  )
}
export function explicitDollars(text: string) {
  return [...dollarsIn(text).matchAll(price)].map(dollars)
}
const edits =
  /\b(?:use|replace|set|revise|increase|reduce|decrease|make|correct(?:ed|ion)?|fix|change|adjust|amend|update|move|raise|drop|bump|lower|higher|more than|less than|instead of|should (?:now )?(?:be|read|show)|wrong|off by|typo|understated|overstated|actually|now|rather than|new (?:property )?(?:value|tiv|limit|amount|total)|additional|another|extra|on top of|revised|needs to be|meant to be|should['’]ve been|not the)\b/i
const property =
  /\b(?:TIV|total (?:insured |property )?value|insured value|replacement cost|property|buildings?|locations?|sites?|new warehouse|sov|stock|contents|premises|business income|schedule|worksheet|workbook|limits?)\b/i
const nonProperty =
  /\b(?:claims?|paid|reserve|deductible|premium|sales|turnover|gross receipts|GL|liability|water damage|auto|revenue|loss(?:es)?)\b/i
const unchanged =
  /\b(?:remains?(?: at| as)?|unchanged|no changes?|was last year|old thread|prior policy|expiring limit)\b/i
const total =
  /\b(?:TIV|(?:grand |property |insured )?total(?: insured| property)?(?: value)?|total across|aggregate property value|value for all sites)\b/i

function dollars(match: RegExpMatchArray) {
  const [, integer, frac = '', unit = ''] = match
  const scale = /^m/i.test(unit) ? 1_000_000 : unit ? 1_000 : 1
  const product = BigInt(integer.replaceAll(',', '') + frac) * BigInt(scale)
  const den = BigInt(10 ** frac.length)
  if (product % den !== BigInt(0)) return null
  const value = Number(product / den)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}
function clauses(text: string) {
  return text.split(/(?<=[!?;])\s+|\.\s+(?=[A-Za-z0-9$])/).filter(Boolean)
}
export function possibleRevaluation(text: string, sites: Site[]) {
  return clauses(dollarsIn(text)).some((part) => {
    if (!/\d/.test(part)) return false
    if (
      !/[$€£¥]|\b(?:USD|CAD|EUR|GBP|thousand|million|insured value|limits?|TIV)\b/i.test(part) &&
      !edits.test(part)
    )
      return false
    if (
      /\b(?:last year|prior year|prior policy|expiring (?:limit|year|value)|old thread)\b/i.test(part) &&
      !/\b(?:now|should|change|new term|instead|today|current|use|this year|correct)\b/i.test(part)
    )
      return false
    const names = locationMatches(part, sites)
    // Matching a single explicit portfolio total can confirm the submitted
    // value. Never apply this exemption to a site, component, delta or option.
    const amounts = explicitDollars(part)
    if (
      !names.length &&
      sites.length &&
      sites.every((r) => r.amount && r.amount > 0) &&
      amounts.length === 1 &&
      amounts[0] === sites.reduce((sum, row) => sum + row.amount!, 0) &&
      /\b(?:total|TIV|all locations|both (?:[a-z]+ )?(?:sites|locations)|as (?:shown|filed|submitted) (?:on|in) (?:the )?(?:application|schedule))\b/i.test(
        part,
      ) &&
      /\b(?:keep|as shown|matches|unchanged|as filed|remains?)\b/i.test(part) &&
      !/\b(?:per|each|above|below|only|one|wrong|new|increase|decrease|instead|raise|reduc\w+|subtract|shift|move|transfer|add|extra|contents|stock|building|business income|BPP|GL|liability|excluding|if|except|unless|not|limit|correction|current value|replacement cost|rather than|confirm whether)\b|[%?]/i.test(
        part,
      )
    )
      return false
    const money =
      /(?:[$£€¥]\s*\d|\b(?:USD|CAD|EUR|GBP|AUD)\s*\d|\b\d[\d,.]*\s*(?:mm|m|k|million|thousand)\b)/i.test(part)
    if (
      !money &&
      names.length === 1 &&
      /\b(?:state|construction|building type|structure type)\b/i.test(part) &&
      !/\b(?:TIV|total|amount|limit|reduc\w*|increas\w*|valuation|value|price|cost|dollars?|million|thousand)\b/i.test(
        part,
      )
    ) {
      const street = names[0].address.split(',')[0].toLowerCase().trim()
      const rest = part
        .toLowerCase()
        .replace(street, '')
        .replace(/\b(?:loc(?:ation)?|site|premises)\s*#?\s*\d+\b/g, '')
      if (!/\d/.test(rest)) return false
    }
    const subject = total.test(part) || names.length > 0 || property.test(part)
    if (!edits.test(part) && !(subject && money)) return false
    if (
      nonProperty.test(part) &&
      !/\b(?:TIV|property (?:limit|value)|total insured value)\b/i.test(part) &&
      (!names.length ||
        !edits.test(part) ||
        (/\b(?:paid|reserve|loss|claim|deductible|premium)\b/i.test(part) &&
          !/\b(?:building|stock|contents|tiv|property value)\b/i.test(part)))
    )
      return false
    if (
      unchanged.test(part) &&
      !/\b(?:except|but|instead|should|wrong|amend|revise|change to|use)\b/i.test(part)
    )
      return false
    return Boolean(subject || money)
  })
}
function requested(text: string, filed: number) {
  text = dollarsIn(text)
  const matches = [...text.matchAll(price)]
  if (
    !matches.length ||
    matches.length > 2 ||
    /\b(?:if|maybe|may|approx(?:imately)?|pending|could be|might|perhaps|option|estimated|either)\b|[?]/i.test(
      text,
    )
  )
    return null
  const values = matches.map(dollars)
  if (values.some((v) => v === null)) return null
  if (values.length === 2) {
    const [first, second] = values
    if (
      first === filed &&
      second !== filed &&
      /\b(?:should (?:be|read)|wrong|now|correct(?:ed)? (?:amount|value)|to|instead (?:use|of)|use)\b/i.test(
        text.slice(matches[0].index! + matches[0][0].length, matches[1].index),
      )
    )
      return second
    if (
      second === filed &&
      first !== filed &&
      /\b(?:not|still (?:says|shows|lists)|instead of|rather than|replaces|down from|up from|previously)\b/i.test(
        text.slice(matches[0].index! + matches[0][0].length, matches[1].index),
      )
    )
      return first
    return null
  }
  const value = values[0]!
  if (
    /\b(?:additional|another|extra)\s+(?:USD\s*|\$)\s*\d|\bon top of (?:the |what |our )|\b(?:higher|more|less|lower)\s+(?:at|on|for|than)\b|\b(?:increase|raise|bump|decrease|lower|reduce|adjust|change)\b.{0,60}\bby\s*(?:USD|\$)/i.test(
      text,
    )
  ) {
    const up = /\b(?:higher|more|increase|raise|bump|extra|another|additional|on top of)\b/i.test(text)
    const down = /\b(?:lower|less|decrease|reduce)\b/i.test(text)
    if (up === down) return null
    return filed + (up ? value : -value)
  }
  if (
    /\b(?:off by|wrong at|overstated|understated|short by|out by|delta|difference|plus|minus|by|not)\s*(?:USD\s*|\$)\d/i.test(
      text,
    )
  )
    return null
  if (
    /[+-]\s*(?:USD|\$)|\b(?:add(?:itional)?|plus|less|more|decrease|increment|extra|increase|adjustment|over|under|shortfall|by)\s+(?:USD|\$)/i.test(
      text,
    )
  )
    return null
  return value
}
/** If the copy contains an exact street but the number differs, do not
 * apply the correction to a neighbouring insured building. */
function wrongNumber(site: Site, text: string) {
  const address = site.address.split(',')[0].toLowerCase().trim()
  const match = address.match(/^(\d+)\s+(.+)$/)
  if (!match) return false
  const name = match[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const mentions = text.toLowerCase().matchAll(new RegExp('\\b(\\d+)\\s+' + name + '\\b', 'g'))
  return [...mentions].some((x) => x[1] !== match[1])
}
const uncertainFigure =
  /\b(?:no (?:property )?changes? (?:are|is)|(?:never|don['’]t|do not|must not|cannot|not to) (?:use|apply|accept|assume|raise|increase|reduce|change|set)|subject to (?:the |our |their )?(?:approval|valuation|confirmation|appraisal)|either|or maybe|not yet confirmed|not final|indicative only|foreign currency|GBP|CAD|EUR|AUD|Canadian|euros?|pounds?)\b|[€£¥]/i
function sameRow(a: Site, b: Site) {
  return a.address.trim().toLowerCase() === b.address.trim().toLowerCase() && a.state === b.state
}
/**
 * Keep broker instructions separate from insured facts. Reconstruct the filing the
 * broker saw from the retained document versions. Never project two edits, a fuzzy
 * unit or an unsupported component onto the total. Only selected forms can agree.
 */
export function valueNotices(s: Submission): ValueNotice[] {
  const result: ValueNotice[] = []
  const selectedGrid = current(s, 'schedule'),
    selectedApp = current(s, 'application')
  for (const message of s.messages) {
    const turn = message.number
    const previous = s.files.filter((d) => d.sheet && d.mail < turn)
    const candidates = previous.length ? previous : s.files.filter((d) => d.sheet && d.mail === turn)
    const grid = candidates.at(-1),
      sheet = grid?.sheet
    if (
      !grid ||
      !sheet?.total ||
      grid.problems.length ||
      sheet.optionalLastSite ||
      candidates.filter((f) => f.mail === grid.mail).length !== 1
    )
      continue
    const evidence = authored(lines(message)).filter(
      ({ id, text }) => !id.endsWith('.S') || !inherited(text, s.messages.slice(0, turn - 1).flatMap(lines)),
    )
    if (evidence.some((l) => uncertainFigure.test(l.text))) continue
    // Different revisions to one or more locations must be reconciled as a
    // set. Showing independent totals for each row could suggest two routes.
    const valuationLines = evidence.filter(
      (l) => possibleRevaluation(l.text, sheet.sites) && explicitDollars(l.text).length,
    )
    if (valuationLines.length > 1) continue
    const start = result.length
    for (const { id, text } of evidence) {
      if (
        /\b(?:last year|prior (?:term|year|period|policy)|old e?mail|expiring (?:value|limit))\b/i.test(
          text,
        ) &&
        !/(?:\b(?:now|change to|instead|this year|(?:current|correct) (?:TIV|total) (?:is|should))\b|use \$)/i.test(
          text,
        )
      )
        continue
      const matching = locationMatches(text, sheet.sites)
      const letter = sheet.sites.filter((site) => {
        const siteId = site.id.split('/')[0].trim()
        return (
          /^[a-z0-9]{1,5}$/i.test(siteId) &&
          new RegExp('\\b(?:site|loc(?:ation)?)\\s*#?' + siteId + '\\b', 'i').test(text)
        )
      })
      const sites = [...new Set([...matching, ...letter])]
      const explicit = total.test(text)
      if (
        sites.length > 1 ||
        (!sites.length && !explicit) ||
        (sites.length && explicit && !/total (?:unchanged|remains)/i.test(text))
      )
        continue
      if (
        !possibleRevaluation(text, sheet.sites) &&
        !total.test(text) &&
        !(sites.length === 1 && /\b(?:value|insured|coverage|worth|is|at|remains?)\b/i.test(text))
      )
        continue
      const site = sites[0]
      if (site && wrongNumber(site, text)) continue
      if (
        nonProperty.test(text) ||
        /\b(?:blanket|expiring|last year['’]s (?:cap|limit)|prior year|old thread|deductible|GBP|CAD|EUR|AUD|Canadian|per sq|per unit|percent|building only|contents|business income|bpp|stock)\b|[%±]/i.test(
          text,
        )
      )
        continue
      if (site?.fields && /\b(?:building|structure|income)\b/i.test(text)) continue
      const filed = site ? site.amount : sheet.total
      if (!filed) continue
      const proposal = requested(text, filed)
      if (!proposal || proposal <= 0 || proposal === filed) continue
      const proposed = sheet.total - filed + proposal
      if (proposed <= 0 || !Number.isSafeInteger(proposed)) continue
      const rows = selectedGrid?.sheet?.sites.filter((r) => site && sameRow(r, site))
      const needs: ValueNotice['needs'] = []
      if (!selectedApp || selectedApp.problems.length || selectedApp.application?.value !== proposed)
        needs.push('application')
      if (
        !selectedGrid ||
        selectedGrid.problems.length ||
        selectedGrid.sheet?.total !== proposed ||
        (site && (rows?.length !== 1 || rows[0].amount !== proposal))
      )
        needs.push('schedule')
      result.push({
        turn,
        line: id,
        text,
        source: { file: grid.id, field: site?.cell || sheet.totalRef },
        address: site?.address,
        filed,
        requested: proposal,
        previous: sheet.total,
        proposed,
        needs,
        comparing:
          (!selectedApp && s.files.some((f) => f.application && !s.retired.includes(f.id))) ||
          (!selectedGrid && s.files.some((f) => f.sheet && !s.retired.includes(f.id))),
      })
    }
    if (result.length - start > 1) result.splice(start)
  }
  // A second instruction only replaces an earlier one for the same interest
  // once selected, corrected documents support the new instruction.
  for (const v of result) {
    if (result.some((other) => other.turn > v.turn && other.address === v.address && !other.needs.length))
      v.superseded = true
  }
  return result
}

/** Narrow case for a broker's written confirmation accompanied by a matching
 * replacement. A self-contradictory line, extra figure or unmatched site fails. */
export function confirmsReplacement(s: Submission, m: Message) {
  const a = current(s, 'application'),
    g = current(s, 'schedule'),
    sheet = g?.sheet
  if (
    !a ||
    !g ||
    !sheet?.total ||
    a.application?.value !== sheet.total ||
    a.problems.length ||
    g.problems.length ||
    ![a.mail, g.mail].includes(m.number)
  )
    return false
  const text = authored(lines(m))
    .filter((l) => !l.id.endsWith('.S'))
    .map((l) => l.text)
    .join(' ')
  if (
    !/\b(?:replac\w*|revis\w*|corrected)\b/i.test(text) ||
    !/\b(?:is correct|confirmed|verified|is right)\b/i.test(text) ||
    /\b(?:unless|except|drop|remove|add|sell|exclude|pending|hold|wait|only|without|instead|higher|lower|sold|moved?|but|uncertain|not|never|don['’]t|cannot|maybe|if|could|might|subject to)\b/i.test(
      text.replace(/\bbuilding is only (?=\$\d)/gi, 'building is '),
    ) ||
    uncertainFigure.test(text) ||
    text.includes('?')
  )
    return false
  let confirmed = false
  for (const part of clauses(text)) {
    const amounts = [...dollarsIn(part).matchAll(price)]
    if (amounts.length === 0) continue
    const matched = locationMatches(part, sheet.sites)
    const named = matched.length === 1 && !wrongNumber(matched[0], part) ? matched[0] : undefined
    // A confirmation may name both the total and one included location.
    // Verify both on the selected sheet instead of discarding either figure.
    if (
      amounts.length === 2 &&
      named &&
      /\bconfirmed\b.+\bincluding\b/i.test(part) &&
      dollars(amounts[0]) === sheet.total &&
      dollars(amounts[1]) === named.amount
    ) {
      confirmed = true
      continue
    }
    if (amounts.length !== 1) return false
    const value = dollars(amounts[0])
    if (
      named &&
      /\bbuilding is (?:only )?[$\d]/i.test(part) &&
      value !== null &&
      named.fields?.building?.amount === value
    )
      continue
    const site = part.match(/\bsite\s*([a-z0-9]+)\b/i)
    if (site) {
      const rows = sheet.sites.filter((r) => r.id.toLowerCase() === site[1].toLowerCase())
      if (
        rows.length !== 1 ||
        rows[0].amount !== value ||
        !/\b(?:should be|is correct|is right)\b/i.test(part)
      )
        return false
    } else {
      if (
        value !== sheet.total ||
        !/\b(?:is correct|verified|confirmed|is right)\b/i.test(part) ||
        matched.length
      )
        return false
      confirmed = true
    }
  }
  return confirmed
}

export const outstandingValues = (s: Submission) =>
  valueNotices(s).filter((v) => !v.superseded && v.needs.length)
