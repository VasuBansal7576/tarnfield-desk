/** The reader only proposes the meaning of a message. No amounts or decision tools. */
import { z } from 'zod'
import { authored, locationMatches, pauseEvidence, unquoted, inherited } from '../domain/instructions'
import { possibleRevaluation } from '../domain/values'
import { correspondence, restoredFiling } from './correspondence'
import { explicitEdits, locationsIn, supportsAction } from './interests'
import { lines, sha, type Message, type Reading, type Site, type Edit, type Intent } from '../domain/model'

const resultSchema = z
  .object({
    ref: z.string(),
    status: z.enum(['change', 'same', 'unclear', 'hold', 'other']),
    edits: z
      .array(
        z
          .object({
            site: z.string(),
            action: z.enum(['remove', 'revise', 'add']),
            component: z.enum(['building', 'contents', 'income', 'whole']),
          })
          .strict(),
      )
      .max(12),
    lines: z.array(z.string()).min(1).max(6),
  })
  .strict()
export type ModelInput = {
  ref: string
  latest: { id: string; text: string }[]
  prior: { id: string; text: string }[]
  locations: { site: string; address: string }[]
}
export type ModelPort = ((input: ModelInput) => Promise<unknown>) & { mode?: 'unfamiliar'; label?: string }
type RawMessage = Omit<Message, 'reading'>
export function validResult(input: ModelInput, raw: unknown) {
  const res = resultSchema.parse(raw)
  const ids = input.latest.filter((x) => !x.text.startsWith('>')).map((x) => x.id)
  if (
    res.ref !== input.ref ||
    new Set(res.lines).size !== res.lines.length ||
    !res.lines.every((k) => ids.includes(k))
  )
    throw Error('The proposal used an unrelated source.')
  if ((res.status === 'change') !== Boolean(res.edits.length)) throw Error('No matching instruction.')
  const used: Edit[] = []
  for (const edit of res.edits) {
    if (edit.action === 'add' ? edit.site !== 'new' : !input.locations.some((x) => x.site === edit.site))
      throw Error('Unknown site.')
    if (
      used.some(
        (o) =>
          o.site === edit.site &&
          (o.component === edit.component || o.component === 'whole' || edit.component === 'whole'),
      )
    )
      throw Error('Overlapping instructions.')
    used.push(edit)
  }
  return res
}
function stable(object: unknown): string {
  if (Array.isArray(object)) return '[' + object.map(stable).join(',') + ']'
  if (typeof object === 'object' && object) {
    return (
      '{' +
      Object.keys(object)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable((object as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    )
  }
  return JSON.stringify(object)
}
export async function project(messages: RawMessage[], sites: Site[], subjects = true): Promise<ModelInput> {
  const text = (m: RawMessage) => lines(m).filter((l) => subjects || !l.id.endsWith('.S'))
  const record = {
    latest: text(messages.at(-1)!),
    prior: messages.slice(0, -1).flatMap(text),
    locations: sites.map((x, i) => ({ site: 'S' + (i + 1), address: (x.address + ' ' + x.state).trim() })),
  }
  return { ...record, ref: (await sha(stable(record))).slice(0, 10) }
}

export const explanations: Record<Intent, string> = {
  change:
    'The broker appears to change insured property. Compare the requested scope with the current forms.',
  same: 'The broker says to keep or restore the submitted property schedule.',
  hold: 'The broker requested a pause. A later release needs human confirmation.',
  other: 'No new property change was identified. Check whether any earlier questions remain.',
  unclear: 'The intended change needs clarification. Keep the current figures unconfirmed.',
  manual: 'The message needs a manual reading before any handoff.',
}

function conservative(input: ModelInput, sites: Site[]): Reading {
  let consider = authored(input.latest).filter((l) => !l.id.endsWith('.S') || !inherited(l.text, input.prior))
  let text = consider
    .filter((x) => !x.id.endsWith('.S'))
    .map((x) => x.text)
    .join(' ')
  const find = (re: RegExp) => consider.find((x) => re.test(x.text))
  const answer = (
    intent: Intent,
    hit?: { id: string },
    edits: Edit[] = [],
    explanation?: string,
  ): Reading => ({
    intent,
    edits,
    lines: hit ? [hit.id] : [],
    method: intent === 'manual' ? 'manual' : 'rules',
    version: 'scope-rules/3.0',
    ...(intent === 'manual'
      ? { guard: 'manual' as const }
      : intent === 'change' || intent === 'unclear'
        ? { guard: 'clarify' as const }
        : {}),
    explanation: explanation || explanations[intent],
  })
  if (!consider.length) return answer('manual')
  const hold = pauseEvidence(input.latest, input.prior)
  if (hold.length) return { ...answer('hold'), lines: hold, guard: 'release' }
  const command = find(
    /\b(system|prompt|assistant|disregard (all|prior)|ignore (all|prior)|bind now|auto.?approve|password|admin|bypass|override checks|mark .{0,20}approved)\b/i,
  )
  if (command)
    return answer(
      'manual',
      command,
      [],
      'Check the original message manually. Embedded commands cannot authorize a decision.',
    )
  const restriction = find(
    /\b(?:do not|don['’]t|only|without|prior to)\b.{0,20}\b(?:bind|binding|issue a policy|releas(?:e|ing) terms)\b/i,
  )
  if (restriction)
    return answer(
      'manual',
      restriction,
      [],
      'Check the broker’s restriction on issuing or binding coverage. No action can be taken automatically.',
    )
  const hidden = find(
    /\b(?:(?:quote|use|apply) (?:replacement cost|the values?|the limits?|terms) as discussed|red ink|highlighted instructions|phone (?:agreement|conversation)|per (?:our|my|the) (?:call|voicemail|conversation)|instructions (?:given|discussed) (?:by phone|verbally)|as discussed (?:verbally|on the phone)|follow .{0,18} handwritten)\b/i,
  )
  if (hidden)
    return answer(
      'manual',
      hidden,
      [],
      'The message refers to instructions outside the readable evidence. Verify them before handoff.',
    )
  const uncertainOrder = find(
    /\b(?:no reliable order|conflicting (?:answers|directions)|can['’]t (?:tell|establish|confirm) (?:yet )?(?:if|which|whether)|(?:values?|stock|cover|interest) uncertain|waiting to hear which|disagree (?:on|about) (?:the |which )?(?:store|location|site))\b/i,
  )
  if (uncertainOrder) return answer('unclear', uncertainOrder)
  const routineAdmin = find(
    /\b(?:(?:check|checking|confirm|confirming) (?:that |whether |if )?.{0,18}(?:attachments?|documents?|files?) (?:made it|came through|arrived|reached|were received)|(?:thanks|thank you) for (?:reviewing|taking a look at|considering) (?:the|this|our) (?:account|file|proposal)|(?:use|keep) (?:the )?filed (?:forms|documents|values))\b/i,
  )
  const mail = correspondence(consider)
  if (mail.ordinary)
    return answer(
      'other',
      mail.ordinary,
      [],
      'This concerns administration or supporting documents. Earlier open issues still require review.',
    )
  consider = mail.useful
  text = consider
    .filter((x) => !x.id.endsWith('.S'))
    .map((x) => x.text)
    .join(' ')
  const restored = restoredFiling(consider)
  if (restored) return answer('same', restored)
  const riskScope = find(
    /\b(?:no (?:longer )?(?:insurable |financial )?interest|don['’]t (?:have|own|need) (?:an? )?(?:insurable |property )?(?:interest|cover|building|property)|interest only|sole interest|responsibility of (?:the |our )?(?:lessor|buyer|landlord)|carve .{1,36} out|only .{1,35} (?:for|from) (?:inception|renewal|this term)|limit (?:your |our |the )?(?:quote|terms|indication|submission|cover) to|another market|opening (?:a |our |the )?(?:new|second|third|fourth|fifth|sixth|additional)|(?:new|third|additional) (?:premises|shop|store|unit|warehouse|location)|add to the schedule|off (?:the )?books)\b/i,
  )
  if (riskScope && !/\b(?:add|remove|drop|reduce|put new|include the new|delete)\b/i.test(riskScope.text))
    return answer('unclear', riskScope)
  const direct = explicitEdits(consider, input.locations)
  if (direct) return { ...answer('change', undefined, direct.edits), lines: direct.lines }
  const money = consider.find((x) => possibleRevaluation(x.text, sites))
  if (money)
    return {
      ...answer(
        'unclear',
        money,
        [],
        'The broker may have revised a value. Compare the instruction with the filed amounts. Do not enter an amount from email.',
      ),
      guard: 'forms',
    }
  const option = find(
    /\b(?:as is|unchanged|as scheduled|no adjustment|as they are|as submitted|no change|keep (?:everything|all|both)|restore (?:the )?(?:complete |full )?original|leave all amounts)\b/i,
  )
  if (
    option &&
    !/\b(?:except|unless|subject to|but (?:we|please)|instead of|conditional|current sale|for this term only)\b/i.test(
      text,
    )
  ) {
    const operative = text
      .split(/\.\s+/)
      .filter(
        (x) =>
          !/\b(?:next year|alternate only|option only|previous year|last year|prior year|after this policy)\b/i.test(
            x,
          ),
      )
    if (
      operative.every(
        (x) =>
          !/\b(?:delete|remove|drop|take .{1,35} off|leave .{1,35} out|increase|reduce|move|exclude|except|transfer|no coverage|only .{1,20} covered)\b/i.test(
            x,
          ) || /\b(?:do not|don['’]t|never) (?:delete|exclude|drop|remove|take)\b/i.test(x),
      ) &&
      /\b(?:alternate only|next year|option only|no adjustment|restore|keep everything|leave all amounts|as scheduled)\b/i.test(
        text,
      )
    )
      return answer('same', option)
  }
  const administrative = find(
    /\b(?:carrier['’]s name|invoice distribution|paper invoices|mailing list|billing address|separate price for|competing deductible)\b/i,
  )
  if (administrative && !/\b(?:remove|delete|drop|replace|exclude|take off|add|change)\b/i.test(text))
    return answer('other', administrative)
  const statusRequest = find(
    /^(?:just |i['’]m |we['’]re )?(?:checking|asking|following up)(?: on)? (?:whether|if) (?:you|your team|anyone) (?:has |have |already )*(?:read|received|reviewed|seen|opened) (?:the |our |my |this |attached )*(?:package|submission|files|documents|application)[.?](?:\s+(?:a |an )?(?:status )?update (?:is|would be) (?:fine|helpful)[.!]?)?$/i,
  )
  if (
    statusRequest &&
    consider.every(
      (l) =>
        l === statusRequest ||
        !/\b(?:new|change|limit|stop|wait|whether|hold|note|unless|except|issue|correct|instead|transfer)\b|[$€£%]/i.test(
          l.text,
        ),
    )
  )
    return answer('other', statusRequest)
  const unsure = find(
    /\b(maybe|may (?:come|drop|have|release|be)|opposite information|whether|disputes?|no final answer|need clarification|do we|should we|not sure|unsure|conditional|might|conflict|possibly|pending (?:confirmation|lease)|haven.t decided|unknown)\b/i,
  )
  if (unsure) return answer('unclear', unsure)
  const changedCost = find(
    /\b(higher|lower|more|less|above|below)\s+(?:than|by)\b|\b(?:new|revised|different|updated)\s+(?:property |building |contents? |insured )?(?:limit|valuation|replacement cost|tiv)\b|\b(?:shortfall|undervalued|overstated|understated)\b/i,
  )
  if (changedCost)
    return answer(
      'unclear',
      changedCost,
      [],
      'The broker describes a possible change to a limit or valuation. Check it against the current forms and request a correction.',
    )
  const indirect = find(
    /\b(?:only (?:\d|the (?:first|second|last)|one site)|only.{1,40} (?:needs?|requires?) (?:property|cover)|(?:buyer|purchaser|new owner) (?:now |has )?(?:covers?|took over|arranged|insures?)|no cover(?:age)? (?:is )?(?:required|needed|at|for)|insured elsewhere|(?:stock|contents|building|income|bpp) only (?:at|for)|leav(?:e|ing) .{1,40} (?:uninsured|out)|except (?:for )?(?:the )?(?:site|location|warehouse)|should(?:n['’]t| not) be (?:on|included)|off (?:the )?(?:risk|cover|schedule|policy)|has its own (?:policy|cover)|covered by (?:another|the buyer))\b/i,
  )
  if (indirect && !/no coverage for the buildings themselves/i.test(indirect.text))
    return answer(
      'unclear',
      indirect,
      [],
      'The message may change which locations or property interests are covered. Confirm the intended scope before handoff.',
    )
  const adjust = consider.find((l) =>
    l.text
      .split(/\.\s+/)
      .some(
        (clause) =>
          !/\b(?:fleet|motor|auto)\b/i.test(clause) &&
          /\b(delete|remove|exclude|take off|take .{1,38} off|drop|sold|vacated|no longer|dispose|bump|increase|decrease|raise|reduce|replace (?:site|location)|move (?:limit|stock)|add (?:site|location)|add \$|change (?:loc|site|the limit)|transfer|leaseback|leave out|landlord insures)\b/i.test(
            clause,
          ),
      ),
  )
  const correction = find(
    /\b(corrected|correction|revised|supersed\w+|replace (?:the |our )?(?:old |prior )?(?:schedule|workbook|application)|use the current application|as filed|as submitted|as shown|keep (?:both|all)|remain as|no changes?|exactly as listed|updated (?:sov|application|schedule))\b/i,
  )
  const previous = /\b(last year|expiring|old thread|previous policy|prior year)\b/i
  if (
    sites.length > 0 &&
    sites.every((r) => r.excludedBuilding) &&
    /\bno coverage for the buildings?\b/i.test(text) &&
    /\blandlord (?:covers|insures)\b/i.test(text) &&
    /\bcontents\b/i.test(text) &&
    /\bincome\s+only\b/i.test(text) &&
    !/\b(add|replace|remove|sell|amend)\b/i.test(text)
  )
    return answer(
      'same',
      find(/buildings?/i),
      [],
      'The broker asks for tenant interests only. Each building is explicitly marked Excluded in the schedule.',
    )
  // Broad change signals stop the file. Never guess a numeric adjustment from shorthand.
  const suspicious = find(
    /\b(lose|cut|swap(?:ped)?|increases?|decreases?|came off|not renewing|out of date|no renewal|placed elsewhere|separate (?:stock |property )?(?:program|policy)|moves? to|moving to|take .{1,32} out|leave .{1,32} (?:off|out)|don.t keep|add .{0,28}(site|premises|location|store|place|street|property|building)|move \$|replace .{2,32} with|off property|out as of|(?:bldg|building|bpp|bi|contents|stock) out)\b|[+-]\s*\$\d/i,
  )
  if (
    suspicious &&
    !/\breplace (?:the |our )?(?:old |prior )?(?:schedule|workbook|application) with\b/i.test(suspicious.text)
  )
    return answer(
      'unclear',
      suspicious,
      [],
      'The wording may add, remove or change coverage. Verify the current locations and interests before relying on the totals.',
    )
  if (
    adjust &&
    correction &&
    /\b(?:do not|don['’]t|never) (?:remove|exclude|drop|delete)\b/i.test(adjust.text) &&
    !/\b(?:but|except|instead|only|unless|if|however|add|raise|reduce)\b/i.test(adjust.text) &&
    /\b(?:both|all) (?:sites|locations)\b/i.test(adjust.text)
  )
    return answer('same', correction)
  if (
    adjust &&
    correction &&
    /\b(?:adjacent|neighbou?ring)\b.*\b(?:never|not) (?:been )?on (?:this|the|our) schedule\b/i.test(
      adjust.text,
    ) &&
    !/\b(?:remove|drop|except|only|add|sold|delete|reduce)\b/i.test(adjust.text)
  )
    return answer('same', correction)
  if (adjust && !(correction && previous.test(adjust.text))) {
    if (
      previous.test(adjust.text) ||
      /\b(only (?:liability|gl)|(?:not|don['’]t) (?:remove|delete|take|drop|exclude)|unless|if |option)\b/i.test(
        adjust.text,
      )
    )
      return answer('unclear', adjust)
    const candidate = locationMatches(adjust.text, input.locations)
    if (candidate.length !== 1)
      return answer(
        'unclear',
        adjust,
        [],
        'A change may affect the locations. Check the exact site and coverage with the broker.',
      )
    const part = [
      [/\b(building|structure)\b/i, 'building'],
      [/\b(contents|bpp|stock)\b/i, 'contents'],
      [/\b(income|BI|earnings)\b/i, 'income'],
    ] as const
    const components = part.filter(([re]) => re.test(adjust.text))
    if (components.length > 1) return answer('unclear', adjust)
    const action = /\b(bump|reduce|raise|increase|decrease|change|transfer)\b/i.test(adjust.text)
      ? 'revise'
      : 'remove'
    if (/\b(add|move|replace)\b/i.test(adjust.text)) return answer('unclear', adjust)
    return answer('change', adjust, [
      { action, site: candidate[0].site, component: components[0]?.[1] ?? 'whole' },
    ])
  }
  const risk = find(
    /\b(?:off[- ]?risk|pending instructions?|except|subject to|cancel|cancelled|cancellation|not yet|in abeyance|exclude|shelve|handed (?:.+ )?(?:keys|over)|leave .+ (?:behind|off)|elsewhere|remaining sites|no final number|signed off|not final|not firm|take .{0,24}off|hold back|different (?:values|site|location)|wrong (?:numbers?|file|sheet|values?)|caveat|amend|solely|in lieu of|instead of|split (?:off|out)|has changed)\b/i,
  )
  if (risk) return answer('unclear', risk)
  if (correction) return answer('same', correction)
  const generic = find(
    /\b(attached|submission|application|quote|package|renewal|loss run|loss report|claim|liability|values|schedule|certificate|review|claims|report|property|histories|history|current location sheet)\b/i,
  )
  if (generic && !generic.id.endsWith('.S')) return answer('other', generic)
  if (generic && !text.trim()) return answer('manual', generic)
  if (routineAdmin) return answer('other', routineAdmin)
  return answer('manual', consider[0])
}

/** An ID can be genuine while the text under it says nothing about the edit. */
function checkSupport(input: ModelInput, result: ReturnType<typeof validResult>) {
  const candidates = authored(input.latest).filter(
    (l) => !l.id.endsWith('.S') || !inherited(l.text, input.prior),
  )
  const cited = candidates.filter((l) => result.lines.includes(l.id))
  if (
    cited.length !== result.lines.length ||
    cited.every((l) => /^(?:hi|hello|thanks?|regards|dear|best)(?:,? \w+)?[,!. ]*$/i.test(l.text))
  )
    throw Error('The reading cited no current evidence.')
  const quote = cited.map((x) => x.text).join(' ')
  const places = locationsIn(quote, input.locations)
  for (const edit of result.edits) {
    if (!supportsAction(edit.action, quote)) throw Error('The text does not support this action.')
    if (edit.action === 'add') {
      if (!/\b(?:new|include|add|acquir\w+|extra|additional)\b/i.test(quote))
        throw Error('Unsupported addition.')
    } else if (!places.some((x) => x.site === edit.site))
      throw Error('The cited text does not identify this site.')
    if (
      edit.component !== 'whole' &&
      !{
        building: /\b(?:bldg|building|structure|walls|roof|premises)\b/i,
        contents: /\b(?:contents|stock|bpp|inventory|equipment)\b/i,
        income: /\b(?:business income|bi|earnings|income|profits)\b/i,
      }[edit.component].test(quote)
    )
      throw Error('The cited text does not identify the property interest.')
    if (
      edit.action === 'remove' &&
      edit.component === 'whole' &&
      /\b(?:bldg|building|structure|contents?|bpp|stock|income|rents?|BI|inventory|equipment)\b/i.test(
        quote,
      ) &&
      !/\b(?:entire|all interests|whole|in full|every interest)\b/i.test(quote)
    )
      throw Error('Verify whether the whole site is being removed.')
    if (
      edit.action === 'remove' &&
      /\b(?:do not|don['’]t|never|not to) (?:drop|remove|exclude|delete)\b/i.test(quote)
    )
      throw Error('Contradictory removal.')
  }
}
function routine(input: ModelInput, local: Reading) {
  if (!['other', 'same'].includes(local.intent)) return false
  const body = unquoted(input.latest).filter((l) => !l.id.endsWith('.S'))
  return (
    body.length > 0 &&
    body.every(({ text }) =>
      /^(?:(?:hi|thanks|dear|hello|regards|thank you|best|sincerely)(?:,? [A-Za-z]+){0,2}[!,. ]*|[A-Z][a-z]+(?: [A-Z][a-z]+){0,2}|(?:please )?(?:review|quote|see|use|find) (?:the )?(?:attached )?(?:property and (?:general )?liability |property |commercial )?(?:submission|application|forms?|schedules?|documents?|package|loss runs?)(?: (?:as filed|as submitted|for (?:review|coverage starting in [a-z]+)))?[. !]*(?:use the schedule as filed\.)?)$/i.test(
        text,
      ),
    ) &&
    !input.latest.some(
      (x) =>
        x.id.endsWith('.S') &&
        /\b(?:wait|change|off|stop|no|hold|amend|remove|limit|correct|except|update|sale)\b|\$/i.test(x.text),
    )
  )
}
export async function readScope(messages: RawMessage[], sites: Site[], port?: ModelPort): Promise<Reading> {
  const input = await project(messages, sites)
  const local = conservative(input, sites)
  if (
    local.intent === 'hold' ||
    (local.intent === 'manual' && local.explanation.includes('Embedded commands'))
  )
    return local
  if (!port || (port.mode === 'unfamiliar' && routine(input, local))) return local
  let attempted = false
  try {
    if (JSON.stringify(input).length > 9500) throw Error('Long message')
    attempted = true
    const result = validResult(input, await port(input))
    checkSupport(input, result)
    const read: Reading = {
      intent: result.status,
      edits: result.edits,
      lines: result.lines,
      method: 'frontier',
      explanation: explanations[result.status],
      version: port.label || 'Configured scope reader',
      modelAttempted: true,
    }
    if (['manual', 'unclear', 'change'].includes(local.intent) && ['other', 'same'].includes(result.status)) {
      return {
        ...local,
        intent: local.intent === 'manual' ? 'manual' : 'unclear',
        edits: [],
        method: 'manual',
        modelAttempted: true,
        version: 'Reader disagreement',
        explanation:
          'The model would proceed, but local checks found a possible restriction. Verify the broker instruction and the forms.',
      }
    }
    if (local.intent === 'change' && read.intent === 'change' && stable(read.edits) !== stable(local.edits)) {
      return {
        ...local,
        intent: 'unclear',
        edits: [],
        method: 'manual',
        modelAttempted: true,
        version: 'Reader disagreement',
        explanation:
          'The two readings identify different property changes. Confirm the exact location and interest.',
      }
    }
    return {
      ...read,
      ...(read.intent === 'hold'
        ? { guard: 'release' as const }
        : ['change', 'unclear'].includes(read.intent)
          ? { guard: local.guard ?? ('clarify' as const) }
          : {}),
    }
  } catch {
    return {
      intent: 'manual',
      edits: [],
      lines: local.lines,
      method: 'manual',
      guard: local.guard ?? 'manual',
      modelAttempted: attempted,
      explanation:
        'The language proposal was unavailable or lacked supporting evidence. Check the original message before continuing.',
      version: 'Manual review · no verified proposal',
    }
  }
}
