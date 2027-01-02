import { current, source, type DocumentFile, type Source, type Submission } from './model'
import { locationMatches, type Sentence } from './instructions'

type Extra = {
  code: string
  category: 'files' | 'value' | 'locations'
  field: 'insured' | 'term' | 'industry' | 'lines' | 'value' | 'gl'
  title: string
  stated: string
  ask: string
  pattern: RegExp
}
/** These items are outside the simple site edit grammar. Each is a check,
 * never a proposal to change the named insured, term, coverage or price. */
const tests: Extra[] = [
  {
    code: 'broker_units',
    category: 'value',
    field: 'value',
    title: 'Check currency and units',
    stated: 'Currency or scale disputed',
    pattern:
      /\b(?:CAD|AUD|GBP|EUR|JPY|INR|Canadian dollars?|foreign currency|dollar signs?|not (?:US |in )?(?:USD|dollars?)|divid(?:e|ed) by \d+|multip(?:ly|lied) by \d+|(?:thousands?|000s?) (?:despite|regardless|instead|even though|rather than|contrary))\b|[€£¥₹]/i,
    ask: 'Please confirm the currency and scale. Send an application and schedule stating the dollar amounts in USD for each location and the full total.',
  },
  {
    code: 'broker_adjustment',
    category: 'value',
    field: 'value',
    title: 'Unverified valuation adjustment',
    stated: 'Revised basis',
    pattern:
      /\b(?:index(?:ed|ing|ation)? (?:factor|uplift|increase|all|the)|unindexed|trend factor|inflation (?:factor|guard|uplift|adjustment)|uplift|undervalued|underinsured|unadjusted)\b|\d+(?:\.\d+)?\s*%\s*(?:higher|lower|increase|decrease|more|less|above|below|uplift)|\b\d{1,3}[ \u00a0]\d{3}[ \u00a0]\d{3}\b/i,
    ask: 'Please send the final insured values in USD, by location and in total, on an updated application and schedule. Please include any adjustments in those amounts.',
  },
  {
    code: 'broker_identity',
    category: 'files',
    field: 'insured',
    title: 'Confirm the legal entity',
    stated: 'Identity in question',
    pattern:
      /\b(?:named insured (?:is|should|changed|will|to be|on)|(?:legal|trading|trade|entity|corporate|business) name(?! on (?:the )?(?:app|application|form)\b)|d\.?b\.?a\.?|doing business as|new owner(?:ship)?|(?:new|different|wrong|changed|revised) (?:insured|entity|applicant)|acquired by|merged (?:with|into)|sold (?:the|their) (?:firm|company|business))\b/i,
    ask: 'Which legal entity is applying for coverage? Please send the application, schedule and carrier loss history for that entity, with any trade names identified separately.',
  },
  {
    code: 'broker_term',
    category: 'files',
    field: 'term',
    title: 'Confirm the policy period',
    stated: 'Term may have changed',
    pattern:
      /\b(?:(?:effective|start|inception|renewal|expiry|expiration|closing) date (?:is now|changed|moves?|to|should)|(?:change[ds]?|shift(?:ed)?|move[ds]?|extend|delay|shorten|amend|backdate|bring forward|push(?:ed)?|postpone)(?:\s+\w+){0,4} (?:effective|start|inception|closing|expiry|expiration|policy term|renewal)|(?:quote|coverage|policy|cover) (?:to |should |will |can )?(?:start|begin|run|expire|end)(?:s|ing)?\s+(?:on |from )?\d|(?:\d+|three|four|six|nine|eighteen) (?:months?|weeks?) (?:only|instead)|short[- ]term (?:policy|cover)|(?:shorten|extend|amend) (?:the |this )?term)\b/i,
    ask: 'Please confirm the start and end dates you need and send the application showing the requested period.',
  },
  {
    code: 'broker_operations',
    category: 'locations',
    field: 'industry',
    title: 'Review occupancy and operations',
    stated: 'Exposure may have changed',
    pattern:
      /\b(?:vacan(?:cy|t)|unoccupied|deep[- ]fr(?:y\w*|ier\w*)|commercial (?:cook\w*|kitchen\w*)|hot work|(?:no[- ]?one|nobody) (?:is |has |has been )?occup\w*|(?:utilities|electricity|water|sprinklers?) (?:have been|are|were|will be) (?:cut off|disconnected|shut off)|tenant (?:left|moved|vacated)|(?:battery|lithium|hazardous) (?:repair|storage|recycling|processing|charging)|change (?:of|in) (?:use|occupancy|operations)|(?:new|different) (?:use|occupancy|trade|activity|operations)|now (?:manufactur\w*|produc\w*|operat\w*|occupied|used|leased|stored)|manufactur(?:ing|es?) (?:paint|chemicals|fireworks)|hazardous|flammable|explosives?|solvents?|asbestos|sprinklers? (?:are )?(?:off|disabled|inoperative)|(?:not|no longer) sprinklered)\b/i,
    ask: 'Please confirm what each site is used for, who occupies it and any hazardous materials stored there. Send a current application and schedule that reflect those details.',
  },
  {
    code: 'broker_cover',
    category: 'files',
    field: 'lines',
    title: 'Check the coverage requested',
    stated: 'Different coverage or terms',
    pattern:
      /\b(?:claims[- ]made|retroactive date|(?:don['’]t|do not|never) (?:cover|include|insure)\b.{0,42}\b(?:inventory|stock|contents|consign\w*|equipment)|property only|(?:only|just) (?:GL|CGL|liability|property) (?:here|this term|cover|please)|only (?:line|coverage|policy) .{0,28}(?:GL|liability|property)|without (?:the )?(?:property|GL|liability)|(?:quote|cover|include|add|request|offer|need)\b.{0,28}\b(?:flood|earthquake|terrorism|windstorm|equipment breakdown|employee theft|cyber extension|ordinance or law)|(?:exclude|strike|drop|omit|no longer need) (?:the )?(?:GL|liability|property coverage))\b/i,
    ask: 'Which coverages and terms should we consider? Please confirm the lines, the basis of coverage and any special endorsements on a current application.',
  },
  {
    code: 'broker_valuation',
    category: 'value',
    field: 'value',
    title: 'Get final values by location',
    stated: 'Values or allocations not final',
    pattern:
      /\b(?:placeholder\w*|not (?:our |the )?final (?:amounts?|values?|figures?|numbers?|valuation|schedule|totals?)|(?:estimates?|provisional) (?:only|values?|figures?)|(?:rebalance|transfer|shift|move|reallocate)\b.{0,55}(?:\d+(?:\.\d+)?\s*%|\bper ?cent\b)|(?:quarter|half|one|two|three|four|five|six|seven|eight|nine|ten) (?:a )?(?:million|thousand) (?:on top|more|less|extra|higher|lower))|\b(?:make (?:that|it)|revise (?:it|that) to|change (?:it|that) to)\s+\d+\.\d+\s+(?:not|instead of|rather than|vs)|(?:values?|amounts?|limits?)\b.{0,40}\b(?:not approved|provisional|pending valuation)\b/i,
    ask: 'Please confirm the final dollar amount at each affected location and the total. Send the final application and location schedule, even if the total is unchanged.',
  },
  {
    code: 'broker_lender',
    category: 'files',
    field: 'lines',
    title: 'Check third-party interests',
    stated: 'A lender or another party may need to be listed',
    pattern:
      /\b(?:additional insured|mortgagee|loss payee|lender['’]s loss payable|interested party|certificate holder)\b/i,
    ask: 'Please provide the legal name and address of each party to be listed, the applicable location and the wording required for each interest.',
  },
  {
    code: 'broker_endorsement',
    category: 'files',
    field: 'lines',
    title: 'Review a special coverage request',
    stated: 'Terms need confirmation',
    pattern:
      /\b(?:co[- ]?insurance|sublimit|deductible|waiver of subrogation|sewer backup|water backup|employee dishonesty)\b.{0,55}\b(?:waive\w*|remov\w*|cap(?:ped)? at|deleted|reduced to|increased to|amended|limit of|added|extended)\b|\b(?:add|waiv\w*|exclud\w*|restric\w*|endorse|reduc\w*)\b.{0,28}\b(?:co[- ]?insurance|subrogation|deductible|sewer backup|water backup)\b/i,
    ask: 'Please confirm the requested change in coverage, the locations it applies to, any sublimits in USD and the required endorsement wording.',
  },
  {
    code: 'broker_sites',
    category: 'locations',
    field: 'industry',
    title: 'Verify the occupied premises',
    stated: 'The address, occupancy or construction may differ',
    pattern:
      /\b(?:(?:mov(?:e|ed|ing)|relocat\w*|transfer(?:red|ring)?) (?:all |their |the |our |some |of )*(?:stock|contents|inventory|equipment|machinery|goods) (?:to|from|into|out|across|off[- ]site)|(?:deed|title) (?:was |has been |is |just )*(?:recorded|transferred|conveyed)|(?:operations|plant|plant location|premises|store|warehouse|business|they|insured) (?:have |has |recently |just )*(?:relocat\w*|moved (?:to|across|out of))|(?:wooden|timber) (?:structure|shell|panels|trusses|walls)|changed hands|(?:buyer|purchaser) (?:completed|settled|closed|took possession)|no longer own|sold (?:on |as of )?(?:friday|yesterday|today|this morning))\b/i,
    ask: 'Please send the current address, state, construction and ownership for each affected site. Which interests should be covered? Please include a corrected schedule and application.',
  },
  {
    code: 'broker_files',
    category: 'files',
    field: 'insured',
    title: 'Request the final documents',
    stated: 'The complete instructions may be elsewhere',
    pattern:
      /\b(?:(?:instructions?|corrections?|changes?|updates?|values?) (?:were |are |is )?(?:in|at|on) (?:a |my |the )?(?:link|text|portal|drive|message|shared folder)|(?:handwritten|pencilled|hand-marked) (?:notes?|changes?|corrections?|instructions?)|(?:file|attachment|PDF|application|schedule) (?:isn['’]t|is not|wasn['’]t|was not) (?:our |the )?(?:latest|final|current))\b/i,
    ask: 'Please attach the current, complete documents to this thread and confirm in writing which instructions they replace. Include any changes that were sent separately.',
  },
  {
    code: 'broker_split',
    category: 'files',
    field: 'gl',
    title: 'Confirm both liability limits',
    stated: 'Limits need confirmation',
    pattern:
      /\b(?:double|halve|increase|reduce|lower|cut|raise) (?:our |the )?(?:liability |GL |CGL )?aggregate\b|\b(?:GL|CGL|general liability|liability limit)\b.{0,28}\b\d{1,2}\s*\/\s*\d{1,2}\b|\b\d{1,2}\s*\/\s*\d{1,2}\b.{0,24}\b(?:GL|CGL|general liability)\b/i,
    ask: 'Please give the general liability limit per occurrence and in aggregate, both in whole USD, on the current application.',
  },
]
export function otherChecks(s: Submission, raw: Sentence[], turn: number, form: DocumentFile) {
  const out: { line: Sentence; rule: Extra; field: string; filed: string; confirmed?: Source[] }[] = []
  if (!form.application) return out
  const candidates = raw.flatMap((line) => line.text.split(/(?<=[.!?;])\s+/).map((t) => ({ line, t })))
  for (const rule of tests) {
    const picked = candidates.find(
      ({ t }) =>
        rule.pattern.test(
          rule.code === 'broker_operations'
            ? t.replace(
                /\b(?:no|without any) (?:change|changes) (?:in|of|to) (?:use|occupancy|operations)\b/gi,
                ' ',
              )
            : t,
        ) &&
        !/\b(?:another|different|separate) (?:account|client|prospect)\b/i.test(t) &&
        !(
          /\b(?:fleet|auto policy|auto quote|motor|payroll|umbrella)\b/i.test(t) &&
          !/\b(?:property|GL|general liability|insured value|TIV)\b/i.test(t)
        ),
    )
    if (!picked) continue
    const { line } = picked
    const field = form.marks[rule.field] ? rule.field : form.marks.lines ? 'lines' : 'insured'
    const filed = form.marks[field]?.text ?? form.insured
    // Never clear an unmodeled exposure from a generic "use as filed".
    // Require staff clearance tied to the exact message and current documents.
    const approval = s.specialist?.find(
      (x) =>
        x.items.includes(rule.code + '-' + line.id) &&
        x.turn === s.messages.length &&
        x.turn >= turn &&
        x.files.join() ===
          s.files
            .filter((f) => !s.retired.includes(f.id))
            .map((f) => f.id)
            .join(),
    )
    const confirmed = approval
      ? [source(form, field), { file: 'mail-' + approval.turn, field: approval.line }]
      : undefined
    const namedVacancy =
      rule.code === 'broker_operations' &&
      /\b(?:vacan(?:cy|t)|unoccupied|tenant (?:left|moved|vacated))\b/i.test(line.text) &&
      !/\b(?:hazardous|chemicals?|solvents?|manufactur\w*|sprinkler\w*)\b/i.test(line.text)
    const location = namedVacancy
      ? locationMatches(line.text, current(s, 'schedule')?.sheet?.sites ?? [], false)
      : []
    const ask =
      location.length === 1
        ? 'Please confirm in writing which units at ' +
          location[0].address +
          ' are vacant and what the occupied space is used for. If values or construction have changed, please send an updated application and schedule.'
        : rule.ask
    out.push({ line, rule: { ...rule, ask }, field, filed, confirmed })
  }
  return out
}
