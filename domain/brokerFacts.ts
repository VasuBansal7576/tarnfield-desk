import {
  activeFiles,
  current,
  lines,
  source,
  usd,
  type DocumentFile,
  type Finding,
  type Message,
  type Source,
  type Submission,
} from './model'
import { authored, inherited, locationMatches, type Sentence } from './instructions'
import { otherChecks } from './material'
import { explicitDollars, valueNotices } from './values'

/**
 * Cross-check material claims independently of the language reader. A letter
 * can change several facts at once, even if its subject and its first sentence
 * look routine. Compare to the forms then on file and to today's active versions.
 * No email is a replacement policy value. Retain the original evidence after repair.
 */
export type BrokerFact = Finding & {
  key: string
  turn: number
  line: string
  filed: string
  stated: string
  resolvedBy?: Source[]
}
const states: Record<string, string> = {
  AL: 'Alabama',
  AK: 'Alaska',
  AZ: 'Arizona',
  AR: 'Arkansas',
  CA: 'California',
  CO: 'Colorado',
  CT: 'Connecticut',
  DE: 'Delaware',
  DC: 'District of Columbia',
  FL: 'Florida',
  GA: 'Georgia',
  HI: 'Hawaii',
  ID: 'Idaho',
  IL: 'Illinois',
  IN: 'Indiana',
  IA: 'Iowa',
  KS: 'Kansas',
  KY: 'Kentucky',
  LA: 'Louisiana',
  ME: 'Maine',
  MD: 'Maryland',
  MA: 'Massachusetts',
  MI: 'Michigan',
  MN: 'Minnesota',
  MS: 'Mississippi',
  MO: 'Missouri',
  MT: 'Montana',
  NE: 'Nebraska',
  NV: 'Nevada',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NM: 'New Mexico',
  NY: 'New York',
  NC: 'North Carolina',
  ND: 'North Dakota',
  OH: 'Ohio',
  OK: 'Oklahoma',
  OR: 'Oregon',
  PA: 'Pennsylvania',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  SD: 'South Dakota',
  TN: 'Tennessee',
  TX: 'Texas',
  UT: 'Utah',
  VT: 'Vermont',
  VA: 'Virginia',
  WA: 'Washington',
  WV: 'West Virginia',
  WI: 'Wisconsin',
  WY: 'Wyoming',
}
const stateNames = Object.entries(states).map(([code, name]) => ({
  code,
  name: new RegExp('\\b' + name + '\\b', 'i'),
  abbr: new RegExp('\\b' + code + '\\b'),
}))
const codes = (text: string) =>
  stateNames.filter((x) => x.name.test(text) || x.abbr.test(text)).map((x) => x.code)
const materials = [
  [
    'Wood frame',
    /\b(?:wood(?:en)?[- ]?frame(?:d)?|timber(?: frame)?|frame construction|frame building|wood construction|combustible frame)\b/i,
  ],
  ['Masonry', /\b(?:masonry|brick)\b/i],
  ['Steel', /\b(?:steel(?:[- ]frame(?:d)?)?|metal construction)\b/i],
  ['Concrete', /\b(?:concrete(?: tilt[- ]up)?)\b/i],
] as const
const material = (value: string) => materials.find(([, re]) => re.test(value))?.[0] ?? value
const words =
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half|quarter|a)[- ]+(?:and a half )?(?:million|thousand|billion|grand)\b/i
const property =
  /\b(?:tiv|insured value|valuation|apprais\w+|property|quote|building|replacement|schedule|sov|property limit|premises|contents)\b/i
const forwarded =
  /\b(?:below|above|forwarded|forwarding|chain|thread|email from|note from|per .{1,28}(?:mail|message|note)|attached (?:email|message|note))\b/i
const use =
  /\b(?:use|apply|rely on|follow|work (?:from|off)|per|based? on|take|match|correct|final|updated|revised|confirm\w*|latest|replace\w*|instead)\b/i
const figures =
  /\b(?:values?|limits?|tiv|amounts?|figures?|appraisal|valuations?|totals?|instructions?|revisions?|corrections?|replacement cost|changes?|basis|numbers?|edits?|directions?|allocations?)\b/i
const gl =
  /\b(?:GL|CGL|general liability|liability limit|per occurrence|each occurrence|per incident|general aggregate)\b/i
const history =
  /\b(?:loss runs?|claims? history|claims? report|loss report|experience report|history of losses)\b/i
const badReport =
  /\b(?:incomplete|out of date|incorrect|missing|wrong|inaccurate|omits?|left out|doesn['’]t (?:show|include|reflect)|does not (?:show|include|reflect)|doesn['’]t (?:cover|account for)|underreports?)\b/i
const newClaim =
  /\b(?:new|fresh|additional|unreported|recent|open|pending|unlisted|undisclosed|another|late reported|outstanding) (?:[a-z-]+ ){0,2}(?:loss|claim|incident|accident|fire|injury|damage)\b|\b(?:fire|loss|theft|injury|claim|incident|flood|accident|damage)\b.{0,100}\b(?:yesterday|today|last night|this week|still being adjusted|not (?:yet )?(?:reflected|included|shown|reported|in|on)|after the report|since then|missing from|since the report)\b/i
const old =
  /\b(?:last year|prior (?:year|term|policy)|last term|old (?:email|policy|thread)|expiring (?:year|policy|limit))\b/i
const update =
  /\b(?:now|correct(?:ion|ed)?|change|replace|this year|use|raise|reduce|current|today|should|new term|update|need|instead|wrong|typo)\b/i
const unrelated =
  /\b(?:billing|mailing|invoice|head office|payment|correspondence|headquarters|mailbox|remittance|postal) (?:state|address|office|department|location)|\b(?:auto|fleet|umbrella|workers['’]? comp|motor|marine|cyber|truck|payroll)\b/i
const notStatement =
  /\b(?:except|unless|if|pending|maybe|might|either|approximately|or perhaps|possibly|not sure|tbc|conditional|subject to|cannot confirm)\b|\?/i
const street = (text: string) => text.split(',')[0].trim().toLowerCase()
function atTurn(s: Submission, kind: DocumentFile['kind'], turn: number) {
  const prior = s.files.filter((f) => f.kind === kind && f.mail < turn)
  const here = s.files.filter((f) => f.kind === kind && f.mail === turn)
  // If the first email had no forms, compare its statements as soon as
  // the first supported attachment arrives. Never lose a warning to ordering.
  const first = s.files.find((f) => f.kind === kind)?.mail
  const group = prior.length
    ? prior
    : here.length
      ? here
      : s.files.filter((f) => f.kind === kind && f.mail === first)
  const candidate = group.at(-1)
  if (!candidate || group.filter((f) => f.mail === candidate.mail).length !== 1) return
  return candidate
}
function newLines(s: Submission, m: Message) {
  return authored(lines(m)).filter(
    (l) => !l.id.endsWith('.S') || !inherited(l.text, s.messages.slice(0, m.number - 1).flatMap(lines)),
  )
}
const quote = (line: Sentence, turn: number): Source => ({ file: 'mail-' + turn, field: line.id })
function repeatedAssertion(s: Submission, turn: number, check: (line: string) => boolean) {
  for (const msg of s.messages.slice(turn).reverse()) {
    const body = newLines(s, msg).filter((l) => !l.id.endsWith('.S'))
    if (
      body.some(
        (l) =>
          notStatement.test(l.text) ||
          /\b(?:but|no longer|not|pending|except|never|don['’]t|wrong|cancel|disregard the confirmation)\b/i.test(
            l.text,
          ),
      )
    )
      continue
    const exact = body.find(
      (l) =>
        /\b(?:confirm(?:ed)?|correct|verified|as filed|as shown|original|as submitted|is right)\b/i.test(
          l.text,
        ) && check(l.text),
    )
    if (exact) return quote(exact, msg.number)
  }
}
export function brokerFacts(s: Submission): BrokerFact[] {
  const out: BrokerFact[] = []
  const selectedApp = current(s, 'application'),
    selectedGrid = current(s, 'schedule')
  const selectedReports = activeFiles(s).filter((f) => f.history && !f.problems.length)
  const corrected = valueNotices(s)
  for (const m of s.messages) {
    const turn = m.number
    const docs = atTurn(s, 'application', turn),
      grid = atTurn(s, 'schedule', turn),
      report = atTurn(s, 'history', turn)
    const a = docs?.application,
      sheet = grid?.sheet
    const raw = newLines(s, m)
    const body = raw
      .filter((x) => !x.id.endsWith('.S'))
      .map((x) => x.text)
      .join(' ')
    function add(
      line: Sentence,
      code: string,
      group: Finding['group'],
      title: string,
      filed: string,
      stated: string,
      detail: string,
      ask: string,
      refs: Source[],
      resolvedBy?: Source[],
      subkey = '',
    ) {
      const key = code + '-' + line.id + subkey
      if (out.some((x) => x.key === key)) return
      out.push({
        key,
        turn,
        line: line.id,
        group,
        code,
        title,
        detail,
        ask,
        filed,
        stated,
        refs: [quote(line, turn), ...refs],
        ...(resolvedBy?.length ? { resolvedBy } : {}),
      })
    }
    if (docs && a)
      for (const { line, rule, field, filed, confirmed } of otherChecks(s, raw, turn, docs)) {
        add(
          line,
          rule.code,
          rule.category,
          rule.title,
          filed,
          rule.stated,
          'The broker mentions a detail that the filed application cannot settle. ' + rule.ask,
          rule.ask,
          [source(docs, field)],
          confirmed,
        )
      }
    const reportGap = raw.find((l) =>
      l.text.split(/(?<=[.!?;])\s+/).some((part) => {
        if (
          unrelated.test(part) ||
          /\b(?:different|separate|another|unrelated) (?:client|policyholder|account|insured|risk)\b/i.test(
            part,
          )
        )
          return false
        const lossPart = part.replace(
          /\b(?:additional|first|secondary|named|joint) (?:insured|mortgagee)(?: and (?:mortgagee|loss payee))?|\bloss payee\b/gi,
          ' ',
        )
        const nil = report?.history?.claims === 0
        if (
          nil &&
          /\b(?:loss|claim|fire|damage|injur\w*|incident|accident|slip and fall)\b/i.test(part) &&
          /\b(?:paid|reserved|incurred|settled|(?:filed|opened|lodged|submitted|reported) (?:a |an |the |another |our )?(?:new )?(?:claim|loss|incident)|was filed|reported to|closed|reopened|adjusted|unpaid)\b/i.test(
            part,
          ) &&
          !/\b(?:no|without|never) (?:reported |known |open |paid |incurred )?(?:claims?|loss(?:es)?|incidents?)\b/i.test(
            part,
          )
        )
          return true
        if (
          /\b(?:(?:premises|store|building|location|warehouse) flooded|(?:pipe|main|sprinkler) (?:has |just )?(?:burst|broke|ruptured)|(?:burst|broken|leaking) (?:pipe|water main)|(?:driver|vehicle|truck|car|forklift)\b.{0,18}\b(?:hit|struck|smashed|crashed|ran (?:into|over)|went through|drove into)|re[ -]?opened|reserve (?:increased|raised)|new reserve|paid (?:another|additional)|carrier (?:has )?(?:opened|reserved)|since .{0,35}(?:runs?|report).{0,50}\b(?:hit|struck|fell|injured|hurt|damage|sued|flooded|fire))\b/i.test(
            part,
          )
        )
          return true
        if (history.test(part) && badReport.test(part)) return true
        const asserted = lossPart.replace(
          /\b(?:no|without|never had|no known|no other|no further) (?:new |recent |open |additional |unreported |pending )?(?:claims?|loss(?:es)?|incidents?|fire)\b/gi,
          ' ',
        )
        const alreadyOpen =
          report?.history?.status.toLowerCase() === 'open' && (report.history.claims ?? 0) > 0
        return newClaim.test(
          alreadyOpen
            ? asserted.replace(/\b(?:open|pending) (?:claim|loss)\b/gi, 'reported incident')
            : asserted,
        )
      }),
    )
    if (reportGap && report?.history) {
      const h = report.history
      const replacement = selectedReports.find(
        (f) =>
          f.mail > turn &&
          f.history!.issued > h.issued &&
          f.history!.spans.some(([, end]) => end >= h.issued) &&
          (f.history!.claims ?? 0) > (h.claims ?? 0) &&
          h.lines.every((l) => f.history!.lines.includes(l)),
      )
      const confirm =
        replacement &&
        repeatedAssertion(
          s,
          Math.max(turn, replacement.mail - 1),
          (t) =>
            /\b(?:loss|claim|incident|fire|injury)\b/i.test(t) &&
            /\b(?:included|shows?|include[sd]|reflected|lists?|accounts? for|recorded)\b/i.test(t),
        )
      add(
        reportGap,
        'broker_loss',
        'history',
        'Loss history needs updating',
        String(h.claims ?? 'Unknown') + ' claims on ' + h.issued,
        'A possible missing loss',
        'The broker describes a gap in the carrier report issued ' +
          h.issued +
          '. Check the incident against a replacement loss run.',
        'Please send updated carrier loss runs covering five years, issued within the last 90 days. Confirm that the reported incident is included, with its date, status and incurred amount.',
        [source(report, 'issued'), source(report, 'claims')],
        replacement && confirm
          ? [source(replacement, 'claims'), source(replacement, 'issued'), confirm]
          : undefined,
      )
    }
    for (const line of raw) {
      for (const part of line.text.split(/(?<=[.!?;])\s+/)) {
        if ((old.test(part) && !update.test(part)) || unrelated.test(part)) continue
        const byId = (sheet?.sites ?? []).filter(
          (item) =>
            /^[\w-]{1,6}$/.test(item.id) &&
            new RegExp('\\b(?:site|loc(?:ation)?|premises)\\.?\\s*#?' + item.id + '\\b', 'i').test(part),
        )
        const places = [...new Set([...locationMatches(part, sheet?.sites ?? [], !byId.length), ...byId])]
        const site = places.length === 1 ? places[0] : undefined
        const foreign = /\b(?:CAD|GBP|EUR|AUD|JPY|Canadian|pounds?|euros?)\b|[€£¥]/i.test(part)
        const amounts = explicitDollars(part)
        if (
          docs &&
          a &&
          gl.test(part) &&
          (amounts.length ||
            words.test(part) ||
            /\b\d{1,3}(?:,\d{3}){1,2}\b|\b\d+(?:\.\d+)?\s*(?:MM?|k|million|thousand)\b/i.test(part)) &&
          !/\b(?:premium|deductible|paid|reserve|sales|revenue|claim|loss|automobile)\b/i.test(part)
        ) {
          const aggregate = /\baggregate\b/i.test(part)
          const occurrence = /\b(?:each|per)[- ](?:occurrence|incident|claim)\b/i.test(part)
          const field = aggregate ? 'aggregate' : 'gl'
          const label = aggregate ? 'GL aggregate' : 'GL per occurrence'
          const expected =
            !foreign && amounts.length === 1 && !notStatement.test(part) && !(aggregate && occurrence)
              ? amounts[0]
              : null
          const appValue = a[field]
          if (!expected || appValue !== expected || !a.lines.includes('GL')) {
            const selected = selectedApp?.application
            const updated = !!(
              selectedApp &&
              selected &&
              selectedApp.mail >= turn &&
              selectedApp.id !== docs.id &&
              !selectedApp.problems.length &&
              selected.lines.includes('GL') &&
              expected &&
              selected[field] === expected
            )
            const restored =
              selectedApp &&
              selected &&
              selected[field] &&
              repeatedAssertion(
                s,
                turn,
                (t) =>
                  gl.test(t) &&
                  aggregate === /\baggregate\b/i.test(t) &&
                  explicitDollars(t).length === 1 &&
                  explicitDollars(t)[0] === selected[field] &&
                  !foreign,
              )
            const orig = appValue ? usd(appValue) : 'No stated limit'
            add(
              line,
              'broker_' + field,
              'files',
              label + ' needs confirmation',
              orig,
              expected ? usd(expected) : 'Unclear limit',
              'The application lists ' +
                orig +
                ' for ' +
                label +
                '. ' +
                (expected
                  ? 'The request indicates ' + usd(expected) + '.'
                  : 'The message contains a different or ambiguous limit.') +
                ' This is separate from the property total.',
              'Please send the revised application confirming the ' +
                label +
                ' limit' +
                (expected ? ' of ' + usd(expected) : '') +
                '.',
              [source(docs, docs.marks[field] ? field : 'lines')],
              selectedApp && (updated || restored)
                ? [source(selectedApp, field), ...(restored ? [restored] : [])]
                : undefined,
            )
          }
        }
        if (site && grid && sheet) {
          // A location and a “total” in the same sentence can refer to two
          // different values. Don't add it to the other sites or price it.
          if (
            docs &&
            a &&
            site.amount &&
            sheet.total &&
            /\b(?:TIV|total|all locations|combined value)\b/i.test(part) &&
            amounts.length === 1 &&
            amounts[0] &&
            amounts[0] !== sheet.total &&
            amounts[0] !== site.amount &&
            !/\b(?:gl|liability|claim|premium|deductible|loss|reserve)\b/i.test(part) &&
            !corrected.some((n) => n.line === line.id)
          ) {
            const match = selectedGrid?.sheet?.sites.filter((x) => street(x.address) === street(site.address))
            const active = match?.length === 1 ? match[0] : undefined
            const valuesOK = !!(
              active &&
              selectedGrid &&
              selectedApp &&
              !selectedGrid.problems.length &&
              !selectedApp.problems.length &&
              selectedGrid.sheet?.total &&
              selectedGrid.sheet.total === selectedApp.application?.value
            )
            const clarified =
              valuesOK &&
              repeatedAssertion(s, turn, (t) => {
                if (
                  !active?.amount ||
                  !selectedGrid?.sheet?.total ||
                  /\b(?:or|either|possibly|about|around|estimate|unless|other|roughly|only|previous|last year|used to|old|replaced|except|aka|approx\w*)\b/i.test(
                    t,
                  )
                )
                  return false
                const parts = t.split(/\s+(?:and|with)\s+(?=(?:the )?(?:total|tiv|combined value)\b)/i)
                if (parts.length !== 2 || /\b(?:tiv|total)\b/i.test(parts[0])) return false
                const located = locationMatches(t, selectedGrid.sheet.sites, false)
                const one = explicitDollars(parts[0])
                const portfolio = explicitDollars(parts[1])
                return (
                  located.length === 1 &&
                  located[0] === active &&
                  parts[0].toLowerCase().includes(street(active.address)) &&
                  one.length === 1 &&
                  one[0] === active.amount &&
                  portfolio.length === 1 &&
                  portfolio[0] === selectedGrid.sheet.total
                )
              })
            add(
              line,
              'broker_allocation',
              'value',
              'Clarify the location and portfolio totals',
              usd(site.amount) + ' at the site · ' + usd(sheet.total) + ' total',
              usd(amounts[0]) + ' in the message',
              'The message names ' +
                site.address +
                ' and a total. Confirm which amount applies to this location and which covers all locations.',
              'Please confirm in one sentence the value at ' +
                site.address +
                ' and the total insured value across all locations, both in USD. Send matching forms if either figure changed.',
              [source(grid, site.cell), source(grid, sheet.totalRef), source(docs, 'value')],
              clarified && selectedGrid && active && selectedApp
                ? [
                    source(selectedGrid, active.cell),
                    source(selectedGrid, selectedGrid.sheet!.totalRef),
                    source(selectedApp, 'value'),
                    clarified,
                  ]
                : undefined,
            )
          }
          const current = selectedGrid?.sheet?.sites.filter((x) => street(x.address) === street(site.address))
          const row = current?.length === 1 ? current[0] : undefined
          const stateCodes = codes(part)
          const materialNames = materials.filter(([, re]) => re.test(part)).map(([name]) => name)
          for (const [kind, signals, filed, column] of [
            ['state', stateCodes, site.state, site.stateCell],
            ['construction', materialNames, material(site.construction), site.buildCell],
          ] as const) {
            const differs = signals.filter((name) => name !== filed)
            if (!filed || !differs.length) continue
            const expected = differs.length === 1 && !notStatement.test(part) ? differs[0] : null
            const matching = !!(
              selectedGrid &&
              row &&
              !selectedGrid.problems.length &&
              selectedGrid.mail >= turn &&
              selectedGrid.id !== grid.id &&
              expected &&
              (kind === 'state' ? row.state : material(row.construction)) === expected
            )
            const confirm =
              row &&
              repeatedAssertion(s, turn, (t) => {
                const matches = locationMatches(t, selectedGrid?.sheet?.sites ?? [])
                if (matches.length !== 1 || matches[0] !== row) return false
                if (kind === 'state') return codes(t).length === 1 && codes(t)[0] === row.state
                const stated = materials.filter(([, re]) => re.test(t))
                return stated.length === 1 && stated[0][0] === material(row.construction)
              })
            const change = kind === 'state' ? 'State' : 'Construction'
            const stated = expected ?? 'Unclear'
            add(
              line,
              'broker_' + kind,
              'locations',
              change + ' differs at site ' + site.id,
              filed,
              stated,
              site.address +
                ' is listed as ' +
                filed +
                '. ' +
                (expected ? 'The broker mentions ' + expected + '. ' : 'The update is ambiguous. ') +
                'Confirm the ' +
                kind +
                ' before applying the appetite guide.',
              'Please confirm ' +
                kind +
                ' at ' +
                site.address +
                ' (' +
                filed +
                (expected ? ' or ' + expected : '') +
                ') and send a corrected schedule.',
              [source(grid, column)],
              (matching || confirm) && selectedGrid && row
                ? [
                    source(selectedGrid, kind === 'state' ? row.stateCell : row.buildCell),
                    ...(confirm ? [confirm] : []),
                  ]
                : undefined,
              '-' + site.id,
            )
          }
        }
      }
    }
    // A broker may intentionally delegate the revision to another author.
    // Never promote quoted/forwarded numbers into a verified amount.
    const indirect =
      forwarded.test(body) &&
      (use.test(body) ||
        /\b(?:include[ds]?|incorporate[ds]?|apply|account for|reflect(?:ing|ed)?)\b/i.test(body)) &&
      figures.test(body) &&
      !/\b(?:ignore|disregard|do not use|don['’]t use|no changes?|old|historical|reference only)\b/i.test(
        body,
      )
    const written = raw.find(
      (l) =>
        words.test(l.text) &&
        !/\b(?:claims?|loss|paid|sales|receipts|auto|gl|liability|revenue|deductible|premium)\b/i.test(
          l.text,
        ) &&
        (property.test(l.text) || locationMatches(l.text, sheet?.sites ?? []).length) &&
        (update.test(l.text) || property.test(body)),
    )
    const external = indirect ? raw.find((l) => !l.id.endsWith('.S') && forwarded.test(l.text)) : undefined
    const signal = written ?? external
    if (signal && grid && sheet && docs && a) {
      const matching =
        selectedApp &&
        selectedGrid &&
        selectedApp.mail > turn &&
        selectedGrid.mail > turn &&
        selectedApp.application?.value &&
        selectedApp.application.value === selectedGrid.sheet?.total &&
        !selectedApp.problems.length &&
        !selectedGrid.problems.length
      const check =
        matching &&
        repeatedAssertion(
          s,
          turn,
          (t) =>
            /\b(?:tiv|total|property value|insured value)\b/i.test(t) &&
            explicitDollars(t).length === 1 &&
            explicitDollars(t)[0] === selectedApp.application?.value,
        )
      add(
        signal,
        'broker_basis',
        'value',
        written ? 'Value written in words' : 'Broker cites another instruction',
        usd(a.value),
        written ? 'Written amount' : 'Instruction outside current note',
        written
          ? 'An amount written in words could change the insured value. No conversion has been applied.'
          : 'The broker points to a separate instruction. Quoted mail cannot establish an effective value.',
        'Please confirm the current property values by location and total in USD in your reply, and attach the current application and location schedule.',
        [source(docs, 'value'), source(grid, sheet.totalRef)],
        check
          ? [source(selectedApp!, 'value'), source(selectedGrid!, selectedGrid!.sheet!.totalRef), check]
          : undefined,
      )
    }
    // A header can be routine even when the body contradicts a filed figure.
    // A separate GL assertion may coexist with the requested TIV on one line.
    for (const line of raw) {
      for (const part of line.text.split(/(?<=[.!?;])\s+/)) {
        if (
          !grid ||
          !sheet ||
          !docs ||
          !a ||
          corrected.some((v) => v.turn === turn && v.line === line.id) ||
          !/\b(?:tiv|total (?:insured |property )?value|total insured|insured value)\b/i.test(part) ||
          old.test(part)
        )
          continue
        const amounts = explicitDollars(part)
        if (
          amounts.length !== 1 ||
          !amounts[0] ||
          amounts[0] === a.value ||
          amounts[0] === sheet.total ||
          locationMatches(part, sheet.sites).length
        )
          continue
        const resolved =
          selectedApp &&
          selectedGrid &&
          selectedApp.application?.value === amounts[0] &&
          selectedGrid.sheet?.total === amounts[0]
        add(
          line,
          'broker_total',
          'value',
          'Email and filed totals differ',
          usd(a.value),
          usd(amounts[0]),
          'A figure in the message does not agree with the filed insured value. Check the context and request current forms.',
          'Please confirm the total insured value in USD and send a consistent application and schedule.',
          [source(docs, 'value'), source(grid, sheet.totalRef)],
          resolved
            ? [source(selectedApp!, 'value'), source(selectedGrid!, selectedGrid!.sheet!.totalRef)]
            : undefined,
        )
      }
    }
  }
  return out
}
export function factFindings(facts: BrokerFact[]): Finding[] {
  return facts
    .filter((f) => !f.resolvedBy)
    .map((f) => ({
      code: f.code,
      group: f.group,
      title: f.title,
      detail: f.detail,
      ask: f.ask,
      refs: f.refs,
      questions: [{ id: f.key, title: f.title, ask: f.ask, group: f.group, refs: f.refs }],
    }))
}
