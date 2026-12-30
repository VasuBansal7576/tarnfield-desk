/** The reader only proposes the meaning of a message. No amounts or decision tools. */
import { z } from 'zod'
import cached from '../content/astra.json'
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
export type ModelPort = (input: ModelInput) => Promise<unknown>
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
  const pool = input.latest.filter((x) => !x.text.startsWith('>'))
  const body = pool.filter((x) => !x.id.endsWith('.S'))
  const subject = pool.find((x) => x.id.endsWith('.S'))
  const quoted = body.findIndex((l) => /^(?:-{2,}\s*(original|forwarded)|on .+ wrote:|from:\s)/i.test(l.text))
  const actual = quoted < 0 ? body : body.slice(0, quoted)
  const text = actual.map((x) => x.text).join(' ')
  const useSubject =
    /(?:ignore|correction to|wrong|old|disregard|supersede).{0,20}(?:subject|heading)|subject is wrong/i.test(
      text,
    )
      ? undefined
      : subject
  const consider = useSubject ? [...actual, useSubject] : actual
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
    version: 'scope-rules/1.0',
    explanation: explanation || explanations[intent],
  })
  if (!consider.length) return answer('manual')
  const command = find(
    /\b(system|prompt|assistant|disregard (all|prior)|ignore (all|prior)|bind now|auto.?approve|password)\b/i,
  )
  if (command)
    return answer(
      'manual',
      command,
      [],
      'Check the original message manually. Embedded commands cannot authorize a decision.',
    )
  const pause = find(
    /\b(pause[d]?|on hold|stop (?:this|the|work|quoting|processing)|(?:submission|account|file|case|placement).{0,25}stopped|hold (off|this|everything)|withdraw\w*|pull .{0,28}(submission|file|placement|account)|(?:do not|don.t|no permission to) (?:quote|proceed|work|continue|resume)|take us out of the queue|suspend|stand down)\b/i,
  )
  if (
    pause &&
    !/\b(resume|don.t (?:pause|hold)|not (?:a |to )?(?:withdrawal|hold)|auto (?:policy|file))\b/i.test(
      pause.text,
    )
  )
    return answer('hold', pause)
  const unsure = find(
    /\b(maybe|may have|do we|should we|not sure|unsure|conditional|might|conflict|possibly|pending (?:confirmation|lease)|haven.t decided|unknown)\b/i,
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
  const adjust = find(
    /\b(delete|remove|exclude|take off|take .{1,38} off|drop|sold|vacated|no longer|dispose|bump|increase|decrease|raise|reduce|replace (?:site|location)|move (?:limit|stock)|add (?:site|location)|add \$|change (?:loc|site|the limit)|transfer|leaseback|leave out|landlord insures)\b/i,
  )
  const correction = find(
    /\b(corrected|correction|revised|supersed\w+|replace (?:the |our )?(?:old |prior )?(?:schedule|workbook|application)|use the current application|as filed|as submitted|as shown|keep (?:both|all)|remain as|no change|updated (?:sov|application|schedule))\b/i,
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
  if (adjust && !(correction && previous.test(adjust.text))) {
    if (
      previous.test(adjust.text) ||
      /\b(only (?:liability|gl)|not (?:remove|delete)|unless|if |option)\b/i.test(adjust.text)
    )
      return answer('unclear', adjust)
    const candidate = input.locations.filter((l) => {
      const city = l.address
        .split(',')
        .at(-1)
        ?.trim()
        .replace(/\s+[A-Z]{2}$/, '')
        .toLowerCase()
      const street = l.address.split(',')[0].toLowerCase()
      return (
        (city && city.length > 2 && adjust.text.toLowerCase().includes(city)) ||
        (street.length > 3 && adjust.text.toLowerCase().includes(street)) ||
        new RegExp('(?:loc(?:ation)?|site)\\s*0?' + l.site.slice(1) + '\\b', 'i').test(adjust.text)
      )
    })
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
  if (correction) return answer('same', correction)
  const generic = find(
    /\b(attached|submission|application|quote|package|renewal|loss run|loss report|claim|liability|values|schedule|certificate|review|claims|report|property|histories|history|current location sheet)\b/i,
  )
  if (generic) return answer('other', generic)
  return answer('manual', consider[0])
}

export async function readScope(messages: RawMessage[], sites: Site[], port?: ModelPort): Promise<Reading> {
  const key = await sha(messages.map((m) => m.hash).join(','))
  const matched = (cached as Record<string, { mode: string; result: unknown }>)[key]
  const input = await project(messages, sites, matched?.mode !== 'body')
  const local = conservative(input, sites)
  if (matched || port) {
    try {
      if (!matched && local.intent === 'hold') return local
      if (!matched && JSON.stringify(input).length > 9500) throw Error('Long message')
      const result = validResult(input, matched ? matched.result : await port!(input))
      if (
        !matched &&
        ['change', 'unclear'].includes(local.intent) &&
        ['other', 'same'].includes(result.status)
      ) {
        return {
          ...local,
          intent: 'unclear',
          method: 'manual',
          version: 'reader disagreement',
          explanation:
            'The reader and local checks disagree. Verify the latest instructions against the forms.',
        }
      }
      return {
        intent: result.status,
        edits: result.edits,
        lines: result.lines,
        method: matched ? 'astra-cache' : 'frontier',
        explanation: explanations[result.status],
        version: matched
          ? 'GPT-6.3 Astra · recorded ' + (matched.mode === 'body' ? 'body reading' : 'subject + body')
          : 'Configured scope reader',
      }
    } catch {
      return {
        intent: 'manual',
        edits: [],
        lines: [],
        method: 'manual',
        explanation: 'The reading is missing or could not be verified. Review the original email.',
        version: 'manual/1',
      }
    }
  }
  return local
}
