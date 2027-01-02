import type { Sentence } from '../domain/instructions'

/** Suppress common distractions only at the sentence level. A genuine property
 * instruction elsewhere in the same message must still be considered. */
const footer =
  /^(?:confidentiality(?: notice)?[ .:-]+)?if (?:you (?:received|have received) (?:this|it) |received )?(?:this (?:email |message )?)?in error.*\b(?:delete|destroy)\b.*\b(?:email|message|attachment|copy)\b/i
const separate =
  /\b(?:contact list|mailing list|distribution list|invoice distribution|paper invoices?|contact record|sales staff|payroll only|lender address|agency directory)\b/i
const change =
  /\b(?:increase|raise|drop|remove|reduce|cancel|exclude|delete|replace|revise|change|move|transfer|stop|do not|don['’]t|only|no longer|new|claim|owner)\b/i
const property =
  /\b(?:property|schedule|building|warehouse|contents|stock|bpp|TIV|insured values?|coverage|income|structure|policy|premises|SOV|locations?|sites?)\b/i
const admin =
  /\b(?:e?mail (?:address|inbox)|inbox|voicemail|meeting|calendar|follow[- ]?ups?|following up|receipt|zoom|reschedule|fax|accounting|underwriting photos?|inspection photos?|photo of|construction question|deductible|prior[- ]loss|experience report|updated loss runs?|property report|claims? report|loss summary|policy numbers?|GL (?:aggregate|\d)|liability certificate|liability limits?|auto quote|construction type|file name|attachment(?:s)? on my message)\b/i
const operative =
  /\b(?:sell|sold|moved|buy|buyer|defer|permission|condition|exception|except|as discussed|pending|price|wants? cover|instead|before|until|unless|unsure|maybe|entirely|leased?|not sure|no cover|uncertain|transfer|need to|higher|lower|should be)\b/i
// Peel off housekeeping one sentence at a time. Never erase a mixed
// instruction merely because one fragment discusses a certificate or a call.
const scheduling =
  /\b(?:zoom|meeting|video call|teams call|calendar|same link|reschedule|can take \d{1,2}:\d{2})\b/i
const clerical =
  /\b(?:office fax|fax number|agency (?:email|phone|address)|customer service inbox|copy (?:our|my) producer|cc (?:our|my) producer|prior-loss documents|distribution list|invoice distribution|photo caption|policy numbers? for|broker contact record|lender contact record|address (?:of|for) (?:our|the) (?:bank|lender))\b/i
const material =
  /\b(?:issued (?:terms|quote)|limits?|building|structures?|property|locations?|sites?|premises|warehouse|income|contents|stock|inventory|BPP|TIV|damage|claim|loss|storage|could you include|occup\w*|change in use|as discussed|until|conditional|separately insured|sell|sold|cover(?:ed|age)?|owner|insured|pause|terms|quote|price|premium|corrected figures?)\b|[$€£%]/i
function routinePart(s: string) {
  if (/^(?:thanks|thank you) for (?:your|the) (?:e-?mail|message|update|reply|note)[!.]?$/i.test(s))
    return true
  const plain = s.replace(/prior-loss documents?/i, 'documents')
  if (material.test(plain)) return false
  if (
    /\b(?:pending|unless|rescind|except|withdraw|go ahead|no work|shelve|do not|cancel|hold|exclusion|this file|processing|submission)\b/i.test(
      s,
    )
  )
    return false
  return (
    (scheduling.test(s) || clerical.test(s)) &&
    !/\b(?:raise|reduce|increase|adjust|transfer|replace|change (?:of|the)|construction|policy period|title|subject|header|above|below)\b/i.test(
      s,
    )
  )
}

export function correspondence(input: Sentence[]) {
  const useful: Sentence[] = []
  let note: Sentence | undefined
  for (const line of input) {
    const left = line.text
      .split(/(?<=[.!?])\s+|;\s*/)
      .filter((raw) => {
        const part = raw.trim()
        if (footer.test(part) && !property.test(part)) return false
        if (
          /^(?:the |our )?(?:auto|motor|fleet) (?:submission|request|renewal|policy) (?:was|is|has been) (?:cancelled|canceled|withdrawn|placed elsewhere)[.!]?$/i.test(
            part,
          )
        ) {
          note ??= line
          return false
        }
        if (routinePart(part)) {
          if (!note || /\b(?:zoom|reschedule|invoice distribution|customer service inbox)\b/i.test(part))
            note = line
          return false
        }
        if (
          separate.test(part) &&
          !property.test(part) &&
          !/\b(?:insur\w*|risk|quote|submission|location|premium|value)\b/i.test(part)
        ) {
          note ??= line
          return false
        }
        if (
          /\b(?:experience|claims?|loss) report (?:was |has been )?(?:cut|issued|printed|generated)\b/i.test(
            part,
          ) &&
          !property.test(part) &&
          !change.test(part.replace(/claims? report/i, 'report'))
        ) {
          note ??= line
          return false
        }
        return true
      })
      .join(' ')
    if (left) useful.push({ ...line, text: left })
  }
  // A body with an administrative call to action can have an unrelated file
  // identifier as its subject. Unresolved earlier messages remain open.
  const ordinary = useful.find((l) => admin.test(l.text))
  const ordinaryBody = useful.filter((l) => !l.id.endsWith('.S'))
  const benign = ordinaryBody.every(
    (l) =>
      !/(?:[$€£¥]|\b(?:USD|CAD|TIV|MM|amend|remove|proceed|nix|keep|wait|without|except|hold|change|instruction|only|add|leave|off|discussed)\b|\d\s*(?:million|thousand|mm|k)\b)/i.test(
        l.text,
      ) &&
      !property.test(l.text) &&
      !operative.test(l.text) &&
      !change.test(l.text) &&
      !/\b(?:above|below|fell through|but|unclear|lost|won['’]t|error|hold|wait|release|add|off|limit|agreement|endorse|inception|withdraw\w*)\b/i.test(
        l.text,
      ),
  )
  const significantSubject = useful.some(
    (l) =>
      l.id.endsWith('.S') &&
      (change.test(l.text) ||
        property.test(l.text) ||
        material.test(l.text) ||
        operative.test(l.text) ||
        /\b(?:limit|TIV|restrict|bind|correction|amended)\b/i.test(l.text) ||
        /[$€£]/.test(l.text)),
  )
  const body = ordinaryBody.map((l) => l.text).join(' ')
  const subject = useful.find((l) => l.id.endsWith('.S'))
  // A concrete instruction in the header can itself be purely administrative.
  // "See above" without a readable subject stays with the manual reader.
  const header = note?.id.endsWith('.S') ? note : subject
  if (
    header &&
    /\b(?:invoice distribution|mailing list|distribution list|withdraw (?:the |our )?(?:auto|motor|fleet) quote request)\b/i.test(
      header.text,
    ) &&
    !material.test(header.text.replace(/auto quote request/i, '')) &&
    !material.test(body) &&
    !change.test(body) &&
    !/\b(?:increase|exclude|drop|move|stop|hold|replace|wait|do not|but|unless|except)\b/i.test(body)
  )
    return { useful, ordinary: header }
  if (benign && !significantSubject) return { useful, ordinary: ordinary ?? note }
  if (!significantSubject) {
    const evidence =
      ordinaryBody.find((l) =>
        /\b(?:deductible|contact record|answer to (?:your|the) construction question|policy numbers|fax number|payroll only|customer service inbox|liability certificate)\b/i.test(
          l.text,
        ),
      ) ?? note
    if (evidence && ordinaryBody.length) {
      // A deductible or an agency contact detail is not a property value.
      // Independent loss, liability and location checks still run on the full text.
      const rest = ordinaryBody
        .flatMap((l) => l.text.split(/(?<=[.!?])\s+/))
        .filter((part) => {
          if (
            /^(?:our |the |that )?(?:lease|report|update|form) (?:is|was) (?:already )?(?:with |sent to )you\b/i.test(
              part,
            )
          )
            return false
          if (/^(?:the )?(?:bank|lender) address (?:is|should be) [\dA-Z ,'.-]+[.]?$/i.test(part))
            return false
          if (
            /^.{0,40}\b(?:fine with|confirm(?:ed)?|accepted|agreed|only)\b.{0,36}\bdeductible\b/i.test(
              part,
            ) &&
            !/\b(?:change|except|property|site|increase|revised|coverage|transfer|building|contents|instead|pending|if|limit)\b/i.test(
              part,
            )
          )
            return false
          if (/\bdeductible is \$[\d,.]+[mk]?[.]?$/i.test(part) && !property.test(part)) return false
          if (
            /^(?:the )?(?:warehouse|store|building) at [\w .'-]+ is (?:steel|masonry|wood frame)\.?$/i.test(
              part,
            ) &&
            /\bconstruction question\b/i.test(body)
          )
            return false
          return true
        })
        .join(' ')
      if (
        !material.test(rest) &&
        !change.test(rest) &&
        !operative.test(rest) &&
        !/\b(?:status|check with|hold|withdraw|before|off|risk|not approved|awaiting approval|ask first)\b/i.test(
          rest,
        )
      )
        return { useful, ordinary: evidence }
    }
  }
  return { useful, ordinary: undefined }
}
const restored =
  /\b(?:restore (?:the |our )?(?:original|complete|entire|full)|as originally (?:filed|signed|submitted)|per (?:the )?(?:attached|original) (?:spreadsheet|application|schedule)|as (?:submitted|signed|supplied|filed)|leave (?:all|both|the submitted) .{1,40}as (?:is|they are)|no adjustment to (?:insured|property)|keep (?:the )?original (?:schedule|values)|original (?:sov|values|schedule) (?:unchanged|unaltered)|remain (?:as|per|in full))\b/i
export function restoredFiling(input: Sentence[]) {
  // A historical deletion only applies to a prior term when the sender
  // explicitly reinstates full coverage for the new schedule.
  const message = input.map((l) => l.text).join(' ')
  if (
    /\b(?:vacan(?:cy|t)|unoccupied|shut(?:down| down)|clos(?:e|ing|ed)|flag (?:this|that)|cease|bind|go no further|stand by|stop|pause|withhold|withdrawing|on hold|freeze|pull (?:it|the file)|under review|without|dispute|revisit|conditional|unconfirmed|smaller|larger|sold|abeyance|cancel (?:the |our )?(?:policy|file|account|submission|application)|skip|on ice)\b/i.test(
      message,
    )
  )
    return
  const current = input.find((l) =>
    /\b(?:go(?:es)? back on|back on (?:the )?(?:schedule|policy)|restore[ds]?|reinstat(?:e|ed))\b.{0,45}\bin full\b/i.test(
      l.text,
    ),
  )
  if (
    current &&
    /\b(?:expiring|previous|earlier|prior) (?:policy |coverage )?(?:year|term|period) only\b/i.test(
      current.text,
    ) &&
    /\b(?:new|current|renewal)\s+(?:schedule|spreadsheet|values|renewal|term)\b/i.test(current.text) &&
    !/\b(?:if|unless|except|pending|subject to|only if|drop|remove|exclude|take off|reduce|increase|add|delete|revise|not|but|instead|override|change|withdraw|close|sold|transfer)\b|[$€£?%]/i.test(
      input.map((l) => l.text).join(' '),
    )
  )
    return current
  // Prefer the sentence stating the in-force scope over "Correction ..." headers.
  const affirmative = input.find((l) =>
    /\b(?:use (?:the |our )?original schedule|whole original schedule|(?:as|per) originally (?:scheduled|submitted)|leave (?:every|the submitted) (?:property row|figures?) (?:in place|as they are)|(?:keep (?:the |our )?original|remain in full on (?:the |our )?submitted) schedule|no adjustment to (?:the )?insured (?:amounts?|values?)|everything in (?:the )?(?:locations? file|schedule) stays|property schedule remains exactly as filed)\b/i.test(
      l.text,
    ),
  )
  if (affirmative) {
    const other = input
      .filter(
        (l) =>
          !l.id.endsWith('.S') ||
          !input.some((t) =>
            /\b(?:old heading|old subject|no withdrawal|disregard (?:that|the) heading)\b/i.test(t.text),
          ),
      )
      .map((l) => l.text)
      .join(' ')
      .replace(
        /\b(?:no adjustment|no withdrawal|no changes?|withdraw (?:my|the) request for (?:extra |more )?(?:business income|contents|stock|coverage)|(?:only )?(?:the )?auto renewal was cancel(?:l)?ed|do not take (?:contents|stock|income|the building) off|only (?:for|the) auto)\b/gi,
        ' ',
      )
    if (
      !/\b(?:pending|if|unless|subject to|except|but|reduced?|delete|remove|adjust|raise|increase|add|do not|don['’]t|not|wrong|change|amend|revise|reverse|stop|separate (?:property|building) policy|withdraw|new site|instead|transfer|issued elsewhere|sold|closed|both ways|take off|drop|off the|hold (?:until|this)|exclude|swap)\b|[$€£?%]/i.test(
        other,
      )
    )
      return affirmative
  }
  const signal = input.find((l) => restored.test(l.text))
  if (!signal) return
  const prose = input.map((l) => l.text).join(' ')
  if (
    !/\b(?:cancel|withdraw|withdrawn|ignore|disregard|rescind|retract|never mind|go back|restore)\b/i.test(
      prose,
    )
  )
    return
  const remaining = prose.replace(
    /\b(?:cancel|withdraw|retract|ignore|disregard|rescind) (?:the |my |our )?(?:previous |earlier |prior )?(?:transfer|change|note|instructions?|message|request)(?: (?:made |i requested )?earlier)?\b/gi,
    '',
  )
  if (
    /\b(?:except|unless|if|pending|unclear|option|only|maybe|subject to|do not|don['’]t|not|but|instead|possibly|add|remove|raise|move|increase|decrease|exclude|omit|drop|sold|close|sell|reduce|delete|transfer|cancel|out of|off (?:this|the|that)|coming off|still (?:need|want)|wrong|new site)\b/i.test(
      remaining,
    ) ||
    /[$€£?]/.test(remaining)
  )
    return
  return signal
}
