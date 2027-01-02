import { lines, type Message } from './model'

export type Sentence = { id: string; text: string }
export function unquoted(input: Sentence[]) {
  const usable: Sentence[] = []
  let quoted = false
  for (const line of input) {
    const text = line.text.trim()
    // A name, valediction or phone signature is not a reply boundary.
    // Brokers often add a PS beneath it. Stop at real quoted history.
    if (text.startsWith('>') || !text) continue
    if (
      /^(?:-{2,}\s*(original|forwarded)|begin forwarded message:|on .+ wrote:|from:\s+.*[@<])/i.test(text)
    ) {
      quoted = true
      continue
    }
    if (quoted) continue
    if (
      /^(?:sent from my (?:iphone|ipad|android|mobile|phone)|best regards|kind regards)[,! .]*$/i.test(text)
    )
      continue
    usable.push(line)
  }
  return usable
}
export function authored(input: Sentence[]) {
  const clean = unquoted(input)
  const body = clean.filter((x) => !x.id.endsWith('.S'))
  const subject = clean.find((x) => x.id.endsWith('.S'))
  const superseded = body.some((x) =>
    /(?:ignore|correction to|wrong|old|disregard|supersede).{0,25}(?:subject|heading)|subject (?:is |was )?wrong/i.test(
      x.text,
    ),
  )
  return subject && !superseded ? [...body, subject] : body
}
export function supportingLines(m: Pick<Message, 'body' | 'subject' | 'from' | 'sender' | 'number'>) {
  return unquoted(lines(m)).filter(
    ({ text }) =>
      text.length >= 5 &&
      text !== m.from &&
      text !== m.sender &&
      !/^(hi|hello|dear|hey|thank you|thanks|regards|best|sincerely)(?:\s+[\w.]+){0,2}[,.! ]*$/i.test(text),
  )
}
const pauseWords = [
  // Check authority to work and contact separately from changes to insured
  // interests. Do not infer permission from a separate request for review.
  /\b(?:no (?:more|further) (?:work|action|communication|correspondence|contact|processing)|no (?:chasing|contact|correspondence|follow[- ]?up|calls?|reply|responses?) (?:please|needed|until|before|allowed|permitted)|no (?:terms?|quote|pricing) (?:or|and) (?:further )?(?:contact|outreach|follow[- ]?up|reminder|call|email)|no (?:calls?|contact)[, ]+(?:emails?|terms?|texts?|or emails?))\b/i,
  /\b(?:appointment|mandate|permission|authori[sz]ation|authority) (?:has |just |was |is |has been ){0,3}(?:lapsed|lost|expired|withdrawn|revoked|rescinded)\b|\b(?:barred|forbids?|prohibited|forbidden) (?:any |all |further )*(?:communicat\w*|marketing|contact|work)\b/i,
  /\b(?:no longer (?:want|need)|not to do|do not do|don['’]t do|mustn['’]t do) (?:any |further |more )*(?:work|anything|review|action)\b|\b(?:freeze|stop) (?:all |it |the )?(?:here|now|immediately|work|everything|processing)\b|\b(?:file|submission|application|review|placement) (?:frozen|parked|suspended|withdrawn|cancelled|canceled)\b/i,
  /\b(?:sent (?:you )?(?:the |our |this |that )?(?:property |liability |submission )?(?:file|submission|application|mail|account|package) (?:by mistake|in error)|(?:delete|return|discard) (?:it|this|the \w+) (?:unworked|unopened|unread)|recall (?:this|my|the) (?:email|submission))\b/i,
  /\b(?:leave|keep|put|place)\b.{0,34}\b(?:submission|application|it|file|account|placement)\b.{0,25}\b(?:parked|on ice|on the shelf|in the drawer|on the back burner|inactive)\b|\boff (?:the|your) (?:chase|follow[- ]?up) list\b/i,
  /\b(?:accepted|taking|went with|agreed to) (?:the |our |another |a )?(?:incumbent|competitor|other (?:company|insurer|carrier|market))(?:['’]s)?\b/i,
  /\b(?:retirado la solicitud|no env[ií]en (?:nada|la cotizaci[oó]n)|no contin[uú]en|no enviar (?:nada|cotizaci[oó]n))\b/iu,
  /\b(?:bin|scrap|delete|disregard|ignore|set aside|close out|discard|cancel|remove|file away|forget) (?:my |our |the |this |that )?(?:last |prior |earlier |previous |entire |whole )?(?:request|submission|application|account|file|placement|quote request)\b(?! (?:change|amendment|limit|amount|in the subject|version|for (?:auto|liability)))/i,
  /\b(?:(?:lost|losing|gave up|handed back) (?:the |this |our )?(?:account|business|mandate)|(?:take|strike|remove|cross) .{1,42} (?:off|from) (?:your |the )?(?:active |open |pending |work )?(?:list|queue|books|pipeline)|no (?:further )?(?:follow[ -]?up|marketing authority|mandate|outreach|contact)(?: please| until| for now|[.!]|$))\b/i,
  /\b(?:the |our |this )?(?:client|insured|account|whole (?:business|schedule)|entire (?:account|risk|schedule)|business|submission|placement) (?:has |is |was )?(?:now |already )?(?:insured|covered|placed|bound) elsewhere\b/i,
  /\b(?:hit|put|apply|slam(?:med)? on) (?:on )?(?:the )?brakes\b|\b(?:red light|no go|off the table|stand aside|pull back|stand down) (?:on |for )?(?:this|the |our |placement|account|risk|file|submission|quote|terms|now)\b/i,
  /\b(?:haven['’]t|hasn['’]t|have not|has not|didn['’]t|did not|never|not yet|yet to|unable to) (?:yet )?(?:been )?(?:authori[sz](?:e|ed)|clear(?:ed)?|approv(?:e|ed)|allow(?:ed)?|agree(?:d)?|given? .{0,25}(?:permission|go.ahead|green light)|sign(?:ed)? off)(?: .{0,20})? (?:to |going |the )?(?:go to market|market(?:ing)?|approach|proceed|release|send|present|offer|seek|shop|start|place|solicit|work|quote|quotes|quoting|terms|submission|placement)\b/i,
  /\b(?:went|gone|going|placed|bound|signed|renewed|staying|placed coverage|has chosen|has selected|chose|selected|decided to (?:stay|go|bind|sign|renew)) (?:this |it |the (?:risk|account|business|policy|coverage) )?(?:elsewhere|(?:with )?(?:a different|another|the incumbent|our current|their current|an alternate|a competing|an alternative) (?:insurance )?(?:market|insurer|carrier|company|provider|broker))\b/i,
  /\b(?:won['’]t|will not|no longer|aren['’]t|are not|isn['’]t|is not|decided not to|not (?:going to|interested in)) (?:be )?(?:proceed(?:ing)?|mov(?:e|ing) (?:ahead|forward)|pursu(?:e|ing)|require|seek(?:ing)?|need(?:ing)?|go(?:ing)? (?:ahead|to market)|shop(?:ping)?|request(?:ing)?) (?:with |for )?(?:this|the (?:submission|account|proposal|placement|file)|(?:a |any |your |the )?(?:quotes?|quotations?|terms|pricing|offer|proposal)|you)\b/i,
  /\b(?:remove (?:us|yourself) from consideration|(?:our |the )?(?:mandate|authority|permission|authori[sz]ation|approval) (?:to (?:quote|approach|proceed) )?(?:was |is |has been )?(?:revoked|rescinded|withheld|withdrawn|denied)|do nothing|(?:we|i) (?:are |am )?pulling (?:this|it|out|the account)|no (?:quote|indication|response|terms|bid) (?:is |are )?(?:wanted|needed|required)|file (?:this |it )?for (?:reference|information) only)\b/i,
  /\b(?:for (?:your|our) eyes (?:alone|only)|for (?:your|our) (?:desk|team|office) only|(?:keep|limit) .{1,40} (?:within|inside|to) (?:your|the) (?:team|office|desk)|not (?:for|to be shared|to be circulated) (?:external (?:use|distribution)|circulation|distribution|outside|externally)|between (?:us|ourselves) (?:until|for now|while))\b/i,
  /\b(?:keep|leave|put|tuck) .{1,42} (?:in (?:the |a |your |my )?(?:drawer|back pocket|parking lot)|on (?:your |the )?(?:back burner|shelf)|under wraps|between us)|\b(?:sit on|table|shelve|park|defer|freeze) (?:the |this |that |our |any )?(?:one|it|file|request|risk|submission|terms|quote|placement|account|pricing)\b/i,
  /\b(?:for (?:your |our )?(?:internal |preliminary )?(?:review|discussion|reference|information) only|internal (?:review|discussion|circulation|purposes) only|no (?:outbound (?:contact|mail|communication)|distribution|external (?:communication|circulation|distribution)|release of terms|authority to (?:quote|proceed)))\b/i,
  /\b(?:nothing (?:leaves|is to leave|goes outside)|keep (?:it|this|everything|the (?:quote|terms|estimate)) (?:strictly )?internal|take no (?:further )?action|no (?:further )?action (?:on|until|before|please|for)|(?:quote|terms|pricing|proposal) (?:is |are )?(?:under embargo|embargoed|not for release)|(?:don['’]t|do not|please avoid) (?:(?:move|advance|distribute|circulate|publish|share) (?:this|it|the (?:file|quote|terms|proposal)|forward|anything|terms)|(?:take|make) (?:any |a |another |further )?(?:action|move|step|offer)|do (?:anything|any more work)))\b/i,
  /\b(?:no (?:green light|approval|sign.off|authority|clearance) (?:yet|to|from|for)|(?:approval|sign.off|clearance|consent) (?:is )?(?:still )?(?:outstanding|required|needed|pending) (?:before|to|for)|(?:run|clear) .{1,26} (?:past|by|with) .{1,32} before (?:you|we|quoting|issuing))\b/i,
  /\b(?:moratorium on (?:processing|quoting|this)|(?:pulled|cancelled|canceled|stopped|rescinded) (?:our |the |this )?(?:submission|deal|placement|request|file|application)|(?:disregard|ignore|close|cancel|shelve) (?:this |the |our )?(?:entire |whole )?(?:submission|placement|deal|application|account|file)|(?:no (?:longer |further )?need for (?:an? )?(?:quote|indication|terms)))\b/i,
  /\b(?:green light|our blessing|go.ahead|permission|say.so|sign.off|clearance|approval).{0,40}\b(?:before|prior to)\b|\b(?:don['’]t|do not|cannot|can['’]t)\s+(?:go (?:ahead|out|forward)|put anything out)\b/i,
  /\b(?:paus(?:e|ed)|on (?:hold|ice)|put (?:this|it|the file) (?:aside|on the back burner)|(?:halt|stop|freeze) (?:this|the|all|work|quoting|processing)|(?:submission|account|file|case|placement).{0,25}stopped)\b/i,
  /\b(?:hold (?:off|this|everything|(?:the |all )?(?:whole |entire )?(?:file|quote|terms|submission|proposal|pricing|property|processing|review|account|case|placement))|withhold (?:terms|the quote|pricing)|withdraw(?:n|ing|al)?|pull .{0,28}(?:submission|file|placement|account))\b/i,
  /\b(?:do not|don['’]t|cannot|can['’]t|must not|no permission to|shouldn['’]t|refrain from|not to|not allowed to|not permitted to|please avoid)\s+(?:yet |currently |actually )?(?:issue|send|release|present|prepare|provide|offer|quote|proceed|work|continue|resume|process|price|quoting|approach|contact|sharing|sending|issuing|processing|releasing)\b/i,
  /\b(?:take us out of the queue|suspend|stand down|stand by|sit tight|park (?:this|that|the|it)|pencils? down|hold fire|stay put (?:until|for now)|down tools|put a pin in|keep .{0,22} (?:on ice|on the shelf|in abeyance))\b/i,
  /\b(?:not (?:yet )?(?:ready|authori[sz]ed|cleared|permitted) to (?:quote|proceed|issue|release|continue)|no (?:quotes?|quotations?|terms|pricing|indications?|go.ahead|further (?:action|work)) (?:yet|to|for|until|before|at|without|please|should|may|can|are|is|from)|(?:wait|hang on|hang tight) (?:for|on|until|till|before|to|a bit|a minute))\b/i,
  /\b(?:get|need|require|await)(?:s|ed|ing)? (?:our |my |written |client |the ){0,4}(?:permission|approval|go.ahead|confirmation|sign.off|clearance) (?:first|before|to proceed)\b/i,
  /\b(?:quoting|terms|quotes?|pricing|issuance|work) (?:must |should |can |is |has to )?(?:wait|not be released|suspended|blocked|to stop|not go out|not be sent)\b/i,
  /\b(?:before|until|without) (?:we|i|my|our|the client|the owner).{0,36}(?:clearan\w*|sign.off|signs? off|approv\w*|consent|go.ahead|say so|confirm\w*)\b/i,
  /\b(?:keep|leave) .{0,28}(?:in draft|under wraps|internal) (?:until|for now)|\b(?:nothing|no proposal) (?:out|to go out|should go out|goes out|to be issued) (?:yet|until|without|before)|\b(?:quote|terms|work) only (?:when|after|once|if)\b/i,
]
const unrelated =
  /\b(?:auto(?:mobile)?|motor|marine|wc|next acquisition|workers['’]? comp(?:ensation)?|cyber|travel|fleet|umbrella)\b/i
function paused(text: string) {
  return text.split(/(?:\.\s+|[;!\n]|,\s*(?:but |and )?(?=please )|\s+but\s+)/i).some((part) => {
    if (
      unrelated.test(part) &&
      !/\b(?:propert\w*|building|GL|general liability|all lines|entire account)\b/i.test(part)
    )
      return false
    const v = part
      .replace(
        /\b(?:haven['’]t|hasn['’]t|have not|has not|didn['’]t|did not|never|not|no intention of|no plans to) (?:been )?(?:put|hit|apply|gone|placed|bound|renewed|chosen|selected|signed|went) (?:on )?(?:the brakes|elsewhere|(?:with )?(?:a different|another) (?:market|insurer|carrier))\b/gi,
        ' ',
      )
      .replace(
        /\b(?:do not|don['’]t|no need to|no reason to) (?:put|hit|apply) (?:on )?(?:the )?brakes\b/gi,
        ' ',
      )
      .replace(
        /\b(?:no (?:need|reason|requirement) to|don['’]t have to|do not have to) wait (?:for|until|on|to)\b/gi,
        ' ',
      )
      .replace(
        /\b(?:no withdrawal|(?:earlier|previous|prior) (?:instruction|request) (?:is |was )?withdrawn|withdraw (?:my|our|the) (?:prior |previous )?(?:instruction|request)|hold off (?:on )?(?:changing|updating|revising) the (?:gl|liability) (?:aggregate|limit)|while (?:we|i) wait for|(?:don['’]t|do not) issue anything directly to (?:them|the lender))\b/gi,
        ' ',
      )
      .replace(
        /\b(?:(?:there (?:is|was) |we have )?no (?:longer )?(?:need to )?(?:put .{1,18} on )?(?:hold|pause)|(?:not|isn['’]t|no longer) (?:a |on )?(?:pause|hold|withdrawal)|don['’]t (?:pause|hold)|(?:lift|release|remove)(?:d)? (?:our |my |the )?hold|hold (?:has been |is )lifted)\b/gi,
        ' ',
      )
      .replace(
        /\b(?:please )?(?:do not|don['’]t) send (?:another|a) (?:request|reminder) for (?:construction|loss runs?|claims?|building|history)\b/gi,
        ' ',
      )
      .replace(
        /\b(?:we|i|the client) (?:will |can |shall |are |am )?(?:wait(?:ing)?|stand by) (?:for|on) (?:you|your|the carrier|the loss|the report)\b/gi,
        ' ',
      )
    return (
      pauseWords.some((word) => word.test(v)) &&
      !/^(?:the |our )?(?:previous|expiring|prior|last year['’]s) (?:submission|file|placement|policy)\b/i.test(
        v.trim(),
      )
    )
  })
}
/** Keep the evidence on the authored clause, never an embedded reply or inherited Re: subject. */
export function inherited(subject: string, prior: Sentence[]) {
  const strip = (text: string) => text.trim().replace(/^(?:re\s*:\s*)+/i, '')
  return (
    /^re\s*:/i.test(subject) && prior.some((l) => l.id.endsWith('.S') && strip(l.text) === strip(subject))
  )
}
export function pauseEvidence(input: Sentence[], prior: Sentence[] = []) {
  const body = input
    .filter((l) => !l.id.endsWith('.S'))
    .map((l) => l.text)
    .join(' ')
  const usable = authored(input).filter(
    (l) =>
      !l.id.endsWith('.S') ||
      (!inherited(l.text, prior) && !(/\bwithdrawal\b/i.test(l.text) && /\bno withdrawal\b/i.test(body))),
  )
  for (const [i, line] of usable.entries()) {
    if (paused(line.text)) return [line.id]
    const second = usable[i + 1]
    if (
      second &&
      !second.id.endsWith('.S') &&
      !/[.!?]$/.test(line.text) &&
      !paused(second.text) &&
      paused(line.text + ' ' + second.text)
    )
      return [line.id, second.id]
  }
  return []
}
export function locationMatches<T extends { address: string }>(
  text: string,
  locations: T[],
  cityFallback = true,
) {
  const clean = (v: string) =>
    v
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  const line = ' ' + clean(text) + ' '
  const has = (v: string) => v.length >= 3 && line.includes(' ' + v + ' ')
  const street = locations.filter((l, i) => {
    const place = clean(l.address.split(',')[0])
    return (
      has(place) ||
      has(place.replace(/^\d+\s+/, '')) ||
      new RegExp('(?:loc(?:ation)?|site|premises)\\s*(?:#\\s*)?0?' + (i + 1) + '\\b', 'i').test(text)
    )
  })
  if (street.length || !cityFallback) return street
  return locations.filter((l) =>
    has(
      clean(
        l.address
          .split(',')
          .at(-1)
          ?.trim()
          .replace(/\s+[A-Z]{2}$/, '') || '',
      ),
    ),
  )
}
