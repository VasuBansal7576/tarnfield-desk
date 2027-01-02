import {
  activeFiles,
  current,
  lines,
  type Finding,
  type Message,
  type Analysis,
  type Source,
  type Submission,
} from './model'
import { valueNotices } from './values'
import { effectiveDay } from './clock'
import { authored, inherited, locationMatches } from './instructions'

/**
 * A generic request to review a file cannot explain the next sentence.
 * Check each authored instruction before allowing contact or handoff,
 * even on a first submission. The same check runs with any reader.
 */
// Closed vocabulary for mundane correspondence. Account names, known
// premises and amounts are read from this submission. A novel noun or verb
// is enough to stop the shortcut, even after "please review".
const ordinary = new Set(
  `
a account acknowledge across additional after afternoon again ahead all already am amount an and
any anytime application apply april are as ask at attached attachments august back basis be
before best between both bring broker business by call can carrier change changed changes check
checked checking claims client closed commercial confirm confirmation consider considering construction convenience copies copy correct
could cover coverage covered current daily date day days dear december details do document documents
each earlier edits either email end everyone exactly expect february feel figures file filed files
filing filter find fine follow for form forms forward free friday from general get give
gl go good got had has have hello help her here hi his i i'm
if in inbox include includes indicate indication ink insurance insured into is issued it january
july june just keep kindly know known last left let liability like limit limits listed
location locations look looking loss losses made mail mailbox march masonry may me meeting monday
more morning my need needed new next no noon not november now numbers occurrence october
of on one only or original our out package paid per period phone please pm
possible premises prepare present presented proceed processing properties property provided pushed question questions quote reach
reached read ready receipt received records regards remain remains renewal renewing report reported reports request
requested response review reviewing right runs rush safe same saturday schedule see send september shared
should shown signed since site sites sorry start starting status stay stays steel still stopped
submission submitted sunday supplied take team terms thank thanks that that's the their there these
they they're this those three through thursday time tiv to today tomorrow total tuesday two
unchanged up update us usd use valid valuation value values very wait waiting want was
we we'd we're wednesday week were wet when whole will with workbook works worksheet would
yesterday you your
retail type larger pls thx assigned been since holiday match matches instructions return received
confirming end quotes office second first loss history report
replies underwriter sending stands agree open stores working five years year reference confirms
talk spoke read seen whether has heard submitted reviewed usual reply taking together resent supporting address
tell look run adjustment i'm away at
`
    .trim()
    .split(/\s+/),
)
const conditional =
  /\b(?:although|unless|except|other than|conditional|actually|instead of|only if|subject to|but|however|pending|excluding|disregard|including|omit|without|not yet|wrong|withdraw|cancell?ed|override|until)\b/i
const marker =
  /\b(?:on file|instructions?|quote|review|apply|amend|change|issue|accept|correct|proceed|term|applicat\w*|underwrit\w*|bind|settle|insurer|coverage|delay)\b/i
const states: Record<string, string> = { OH: 'Ohio', IN: 'Indiana', PA: 'Pennsylvania' }
const contextOnly = [
  /\b(?:auto(?:mobile)?|fleet|umbrella|cyber|next acquisition|workers comp)\b/i,
  /\b(?:mailing|remittance|postal|head office|billing) address\b/i,
  /\b(?:last year|prior term|old email|in 20\d\d|different account|no effect on|never been on|not on this schedule)\b/i,
]
function explained(t: string, m: Message, s: Submission) {
  const sig = t.replace(/[,!.]+$/, '').trim()
  const form = current(s, 'application')
  const sites = current(s, 'schedule')?.sheet?.sites ?? []
  const names = [
    m.from,
    m.sender,
    s.messages[0]?.sender === m.sender ? s.messages[0]?.from : undefined,
    form?.application?.broker,
    form?.insured,
    ...sites.flatMap((r) => [r.address, r.address.split(',')[0], r.state, states[r.state], r.construction]),
  ]
  if (
    /^(?:hi|hello|dear|thanks|thank you|best|best regards|regards)[ ,!]+(?:[A-Z][a-z]{1,16}[ ,!]*|team|all){1,2}$/i.test(
      sig,
    ) &&
    !/\b(?:stop|hold|wait|pause|cancel|leave|except|but|off|until|reduce|increase|revised|follow|change|see|read|withdraw|sold|only|remove|no|do not)\b/i.test(
      sig,
    )
  )
    return true
  if (
    /^[A-Z]{1,3}$/.test(sig) &&
    m.from
      .split(/\s+/)
      .map((n) => n[0])
      .join('') === sig
  )
    return true
  if (
    /^[A-Za-z. -]{2,52} \| (?:senior |associate |assistant )?(?:agent|producer|broker|manager|account executive)$/i.test(
      sig,
    ) &&
    (m.from === sig.split(' |')[0] || m.sender.split('@')[0].includes(sig.split(' ')[0].toLowerCase()))
  )
    return true
  if (/^(?:email |mail |document |attachment )?delivery (?:status|issue|confirmation|receipt)$/i.test(sig))
    return true
  if (
    /^[A-Z][a-z]{0,14}$/.test(sig) &&
    !/\b(?:stop|pause|withdraw|hold|wait|urgent|pending|cancel|recall|note|changes|correction|unexpected|loss|exception|attention)\b/i.test(
      sig,
    ) &&
    (m.from.startsWith(sig[0] + '.') ||
      m.sender.startsWith(sig.toLowerCase() + '.') ||
      (sig.length === 1 && m.from.startsWith(sig)))
  )
    return true
  if (!sig || names.some((x) => x && sig.toLowerCase() === x.toLowerCase())) return true
  if (/^(?:[A-Z][a-z]+ ){0,2}[A-Z][a-z]+$/.test(sig) && m.from.startsWith(sig)) return true
  if (
    /^[A-Z][A-Za-z. &]{1,50}(?:Brokerage|Insurance|Agency|Partners)(?: [|·-] [A-Za-z ]{1,24})?$/.test(sig) &&
    !marker.test(sig.replace('Insurance', ''))
  )
    return true
  if (
    /^(?:Main office|Office|Phone|Direct|Office address|Tel|Mobile|Fax)[: .+\d-].{0,80}$/i.test(t) &&
    !marker.test(t)
  )
    return true
  const v = sig.toLowerCase().replaceAll('’', "'")
  if (
    contextOnly.some((test) => test.test(v)) &&
    !/\b(?:however|except|this year|now|instead|but|increase|apply (?:it|this|the)|property (?:must|is|has)|move|replace|need|current term)\b/i.test(
      v,
    )
  )
    return true
  if (
    /^(?:for (?:reference|comparison),? )?(?:the )?(?:workbook|sheet|schedule) (?:includes|lists|shows|contains) (?:the )?(?:expiring|previous|prior) (?:column|limits|values) for (?:comparison|reference)$/.test(
      v,
    )
  )
    return true
  if (
    /^(?:our |the )?(?:office|agency) moved to (?:another|a different) floor(?: last (?:month|year|week))?$/.test(
      v,
    )
  )
    return true
  if (
    /^(?:our |the )?(?:\w+ )?(?:meeting|video call|zoom|teams call) (?:was|is|has been) (?:cancelled|canceled|rescheduled|postponed)$/.test(
      v,
    )
  )
    return true
  if (
    /^(?:we|i) can (?:take|make|meet) (?:monday|tuesday|wednesday|thursday|friday)(?: at \d{1,2}(?::\d\d)?\s*(?:am|pm)?)?(?: if that works)?$/.test(
      v,
    )
  )
    return true
  if (/^(?:no need|no reason) to (?:put (?:it|this|the file) on hold|wait|pause)$/.test(v)) return true
  // The complete replacement is independently compared cell by cell.
  // Seeing the word “revised” without a matching file is not evidence.
  const docs = s.files.filter((f) => f.mail === m.number)
  if (
    docs.some((f) => f.application) &&
    docs.some((f) => f.sheet) &&
    /^(?:they |both |these )replace (?:the |our )?(?:prior |previous |earlier |original )?(?:forms|copies|versions)$/.test(
      v,
    )
  )
    return true
  if (
    docs.length &&
    /^(?:please |we |here |is |the |use |an |updated |attached |my |both |and |are |this |a |current |new |location |signed |revised |replacement |corrected |copies |copy |forms? |application |schedule |correction |spreadsheet |provided |report |history |loss |runs? )+$/.test(
      v + ' ',
    ) &&
    /\b(?:revised|corrected|correction|replacement)\b/.test(v) &&
    (!/\bapplication\b/.test(v) || docs.some((f) => f.application)) &&
    (!/\b(?:schedule|spreadsheet)\b/.test(v) || docs.some((f) => f.sheet))
  )
    return true
  if (
    /^(?:the |our |a )?(?:revised |updated |corrected |signed )?(?:application|schedule|loss runs?|claims report) (?:to|will) follow(?: tomorrow| soon| later)?$/.test(
      v,
    )
  )
    return true
  if (
    sites.length &&
    sites.every((r) => r.excludedBuilding) &&
    /^(?:stock,? )?(?:tenant )?contents and (?:business )?income only$/.test(v)
  )
    return true
  if (
    /^(?:please keep (?:the )?)?(?:same|identical) (?:terms|amounts|limits|figures|coverage|values) as (?:before|submitted|filed|quoted)$/.test(
      v,
    )
  )
    return true
  if (
    /^no (?:changes?|adjustments?) (?:in|of|to) (?:use|occupancy|the insured values|this application|the coverage|terms|the submission)$/.test(
      v,
    )
  )
    return true
  if (/^no adjustment to (?:the )?(?:property |insured )?(?:limits|amounts|values)$/.test(v)) return true
  if (/^(?:that|this) is the only update(?: today)?$/.test(v)) return true
  if (conditional.test(v)) return false
  if (/\b(?:only|not|no|before|if|after|until|stop|hold|remove|wait)\b/i.test(v)) {
    if (
      !/\b(?:no (?:change|changes|edits|rush|new (?:claims?|instructions?)|(?:additional )?(?:losses|claims?)|hold|pause|need to wait)|if (?:possible|you have questions|any of the files|there are questions)|do not remove|will stop by|wait for (?:your|the) (?:response|indication|quote))\b/i.test(
        v,
      )
    )
      return false
  }
  // Numbers are not a free pass. The accepted values have to be on file.
  const values = [
    form?.application?.value,
    form?.application?.gl,
    form?.application?.aggregate,
    ...sites.map((r) => r.amount),
  ].filter(Boolean)
  const numbers = v
    .replace(/\b(?:call|phone) [0-9 ()+.-]{7,20}\b/g, 'call ')
    .replace(
      /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) \d{1,2},? 20\d\d\b/g,
      (match) => {
        const d = Date.parse(match.replace(',', '') + ' UTC')
        return Number.isFinite(d) && d / 86400000 === effectiveDay(form?.application?.term) ? 'date' : match
      },
    )
  let residual = numbers
  const termDay = effectiveDay(form?.application?.term)
  if (Number.isFinite(termDay)) {
    const d = new Date(termDay * 86400000)
    if (Number.isFinite(d.getTime())) {
      const month = d.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }).toLowerCase()
      residual = residual.replace(new RegExp('\\b' + month + ' ' + d.getUTCDate() + '\\b', 'g'), 'date')
    }
  }
  for (const name of names)
    if (name && name.length >= 2) {
      const word = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      residual = residual.replace(new RegExp('\\b' + word + '\\b', 'g'), ' ')
    }
  for (const n of values) {
    residual = residual.replaceAll('$' + n!.toLocaleString('en-US'), ' ').replaceAll('$' + n, ' ')
  }
  if (/[\d$£€%+=<>]/.test(residual)) return false
  const tokens = residual
    .replace(/[^a-z'\p{L}]+/gu, ' ')
    .trim()
    .split(/\s+/)
  const stock = v.match(
    /\b(?:will stop by|wait for your|do not remove|no need to wait for a signed release|there is no hold|no rush on)\b/,
  )
  const allowed = stock ? new Set([...ordinary, 'stop', 'remove', 'release', 'hold']) : ordinary
  return tokens.every((k) => !k || allowed.has(k))
}
// Before the first handoff the assistant is already responsible for reading
// the whole opening package. Escalate unexplained changes to exposure,
// consent, monetary terms or evidence. Once handed off, novel wording
// alone is sufficient to require another reader.
const sensitive = [
  /\b(?:unreport\w*|uninsur\w*|injur\w*|damage\w*|fire|hurricane|flood\w*|leak\w*|hit|struck|collision|went through|drove|crash\w*|accident|hospital|hospitali\w*|lawsuit|sued|stolen|broke|broken|theft|steam|deep fry\w*|smoke|explosion|commercial cook\w*|boiler|handwritten|reopened|sue|suit|consign\w*|buyer|leaseholder|carrier .{0,20}(?:aware|notified|told))\b/i,
  /\b(?:coinsur\w*|waiv\w*|endorse\w*|sublimit\w*|conting\w*|payee|lender|mortgag\w*|cap(?:ped)? at|franchise|deductible|additional insured|requirement|condition|provided that|exclu\w*|proviso|warrant\w*|strike|without|restrict\w*)\b/i,
  /\b(?:unoccupied|uninhabit\w*|abandon\w*|nobody|moved (?:our|the|their|to)|relocat\w*|tenant|occup\w*|hazard\w*|battery|lithium|combustible|shop|manufactur\w*|leasehold|sublet|wood\w*|structural|siding|remodel\w*|wiring|utilities|no longer|possession|ownership|changed hands|new owner)\b/i,
  /\b(?:link|hyperlink|elsewhere|texted|outdated|placeholder\w*|inaccurate|unreliable|projection|approximate\w*|don['’]t rely|not final|isn['’]t (?:the )?final|was sold|not (?:a |the )?(?:latest|final|valid|accurate)|clarif\w*|unconfirmed|unauthori\w*|denied)\b|[%€£¥]|[0-9]+\/[0-9]+\/[0-9]+/i,
  /\b(?:to (?:transfer|shift|reallocate|withhold|block)|sell\w*|withdraw\w*|move (?:the )?(?:start|date|value)|reduce|remove|revise|cancel|adjust|do not|revised|increase|decrease|defer|correction|except|ignore|suspend|approval|release|permission|stop work|action|compared to|on top of|additional (?:premium|building|site|amount|limit)|subject to|awaiting|suppress|not authori\w*|exclude)\b/i,
  /[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{Z}\p{S}\s]/u,
]
export function unclassified(
  s: Submission,
  alreadyChecked = new Set<string>(),
  includeOrdinary = false,
): Source[] {
  const missing: Source[] = []
  for (const m of s.messages) {
    // A recognized correction can coexist with a separate, still-unread instruction.
    const tracked = m.reading.lines.some((id) => alreadyChecked.has(id))
    if (
      !['other', 'same'].includes(m.reading.intent) &&
      !(tracked && m.withdrewHandoff && m.reading.intent !== 'hold')
    )
      continue
    const parts = authored(lines(m))
    for (const part of parts) {
      if (
        tracked &&
        /^(?:(?:we|i) (?:just |have )?(?:got|received) (?:a |the )(?:new |revised |updated )?(?:appraisal|survey|valuation)\.?\s*)?(?:nothing else (?:has )?change[sd]?|no other changes)[.!]?$/i.test(
          part.text,
        )
      )
        continue
      if (
        s.specialist?.some((r) => r.line === part.id && r.turn >= m.number) ||
        s.readingFlags?.some((f) => f.line === part.id && f.by === 'underwriter')
      )
        continue
      if (
        part.id.endsWith('.S') &&
        (inherited(part.text, s.messages.slice(0, m.number - 1).flatMap(lines)) || !marker.test(part.text))
      )
        continue
      if (
        part.text
          .split(/(?<=[.!?;])\s+/)
          .every(
            (t) =>
              explained(t, m, s) ||
              (!includeOrdinary && !m.withdrewHandoff && !sensitive.some((r) => r.test(t))),
          )
      )
        continue
      missing.push({ file: 'mail-' + m.number, field: part.id })
    }
  }
  return missing
}

/** The assistant can explain non-standard wording about clerical or filed
 * details. A material unknown must go to the second reader. New messages
 * invalidate the handoff, so a disposition cannot leak into another version. */
export function remainingLines(s: Submission) {
  const accounted = new Set([
    ...(s.analysis.statements ?? []).map((f) => f.line),
    ...valueNotices(s).map((n) => n.line),
  ])
  if (s.scopeReview) accounted.add(s.scopeReview.line)
  if (s.release) accounted.add(s.release.line)
  for (const fact of s.analysis.statements ?? [])
    for (const ref of fact.resolvedBy ?? []) if (ref.file.startsWith('mail-')) accounted.add(ref.field)
  const result = unclassified(s, accounted, true).filter((ref) => !accounted.has(ref.field))
  return result.map((ref) => ({
    ref,
    text: lines(s.messages[Number(ref.file.slice(5)) - 1]).find((l) => l.id === ref.field)!.text,
  }))
}
export function secondReading(s: Submission, alreadyChecked: Set<string>): Finding | undefined {
  const refs = unclassified(s, alreadyChecked).filter((r) => !alreadyChecked.has(r.field))
  if (!refs.length) return
  return {
    code: 'unclassified',
    title: 'Read the uncategorized instruction',
    group: 'scope',
    internal: true,
    detail:
      'This message contains wording the desk could not reconcile with the file. Ask a second reader to identify its effect before contact or handoff.',
    refs,
    ask: '',
  }
}
export function specialistTargets(
  s: Submission,
  analysis: Pick<Analysis, 'statements' | 'problems'> = s.analysis,
) {
  const unread = analysis.problems.find((p) => p.code === 'unclassified')
  if (unread)
    return {
      kind: 'reading' as const,
      items: [...new Set(unread.refs.map((r) => 'communication-' + r.file.slice(5)))],
      refs: unread.refs,
    }
  const facts = (analysis.statements ?? []).filter((x) => x.code === 'broker_operations' && !x.resolvedBy)
  const original = facts[0]
  if (
    !original ||
    original.turn >= s.messages.length ||
    analysis.problems.some((p) => p.code !== 'broker_operations')
  )
    return
  const m = s.messages.at(-1)!
  const sites = current(s, 'schedule')?.sheet?.sites ?? []
  const linesNow = authored(lines(m)).filter((l) => !l.id.endsWith('.S'))
  const uncertain =
    /\b(?:no|not|cannot|couldn['’]?t|hasn['’]?t|isn['’]?t|can['’]?t|unsure|unable|might|may|could|maybe|awaiting|checking|dispute\w*|unconfirmed|unknown|doubt|reject\w*|rumou?r|we think|unverified|unclear|never|please confirm|will confirm|would)\b/i
  if (linesNow.some((l) => conditional.test(l.text) || uncertain.test(l.text) || /[?]/.test(l.text))) return
  // A written vacancy confirmation can be retained as an exception for one
  // identified location. A change of use or hazard needs further evidence.
  const premise = (text: string) => {
    if (
      !/\b(?:vacan(?:cy|t)|unoccupied|tenant (?:left|moved|vacated))\b/i.test(text) ||
      /\b(?:hazardous|storage|flammable|solvents?|asbestos|fireworks|sprinkler\w*|manufactur\w*|change (?:of|in) (?:use|operations)|explosives?)\b/i.test(
        text,
      )
    )
      return
    const list = locationMatches(text, sites, false)
    if (list.length !== 1) return
    const address = list[0].address.split(',')[0].toLowerCase()
    if (!text.toLowerCase().includes(address)) return
    return address
  }
  const locations = facts.map((f) =>
    premise(lines(s.messages[f.turn - 1]).find((l) => l.id === f.line)?.text ?? ''),
  )
  const expected = locations[0]
  if (!expected || locations.some((t) => t !== expected)) return
  const proof = linesNow.find(
    (l) => /\b(?:confirmed|confirming|verified|confirms?)\b/i.test(l.text) && premise(l.text) === expected,
  )
  if (!proof) return
  return {
    kind: 'operations' as const,
    items: facts.map((f) => f.key),
    refs: [{ file: 'mail-' + m.number, field: proof.id }],
  }
}
export function reviewSources(s: Submission) {
  return activeFiles(s).map((f) => f.id)
}
