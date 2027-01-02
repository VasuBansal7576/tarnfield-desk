import { current, lines, type Submission, type Message } from './model'
import { inherited, unquoted, type Sentence } from './instructions'
import { brokerFacts } from './brokerFacts'
import { valueNotices } from './values'

/** Resuming work is a closed set of affirmative instructions. A prefix such as
 * "please proceed" is not enough. The subject and the rest of the authored
 * reply must be consistent with permission for this file, here and now. */
const affirmative = [
  /^(?:(?:please|you (?:may|can)) (?:resume|go ahead|proceed)|go ahead)(?: (?:with |on )?(?:this |the |our )?(?:(?:commercial )?property(?: and (?:general liability|gl))?(?: quote| submission| application| package)?|quote|work|submission|file|application|package|review|quoting))?(?: and (?:quote|resume)(?: the property)?)?$/,
  /^(?:please|you (?:may|can)|go ahead and) quote(?: (?:the |our |this )?(?:commercial )?property(?: and (?:general liability|gl))?(?: package)?)?$/,
  /^(?:please )?(?:lift|release) (?:the|our) hold(?: on (?:this|the) (?:file|submission|application|quote))?$/,
  /^(?:the |our )?hold (?:has been|is) (?:lifted|released)$/,
  /^you have (?:our|my) (?:written )?(?:go[- ]ahead|approval|permission|consent) to (?:proceed|quote|resume)(?: (?:with )?(?:the |this )?(?:property|submission|file|property quote|property package))?$/,
]
const unaltered = [
  /^(?:please )?(?:keep|use) the (?:original |filed )?(?:schedule|values|limits)(?: as (?:filed|submitted))?$/,
  /^(?:both |all )?(?:locations|sites|limits|sites and all limits|values|amounts|coverage|terms|property limits) (?:remain|stay|are) (?:unchanged|as (?:filed|submitted))$/,
  /^no changes?(?: to (?:either location|either site|the (?:original )?(?:terms|schedule|submission|application|values|limits)|any locations))?$/,
  /^(?:the |our |my )?(?:client|insured|producer) (?:just |has )?(?:called back|confirmed|approved)$/,
]
const clean = (x: string) => x.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim()
const sentence = (x: string) =>
  clean(x)
    .replace(/[.,!;]+$/, '')
    .trim()
function permits(t: string) {
  const phrase = t
    .replace(/^(?:(?:yes|okay|ok|confirmed|thanks)[, ]+)+/, '')
    .replace(
      / (?:now|as (?:originally )?(?:filed|submitted)|using the (?:original|filed) schedule|with the (?:original|filed) schedule)$/,
      '',
    )
  return affirmative.some((r) => r.test(phrase))
}
function routineSubject(s: Submission, m: Message) {
  // Repeating a conditional subject in the same thread does not make it safe.
  if (
    /\b(?:draft|internal|pending|tentative|conditional|approval needed|subject to|embargo|do not|don['’]t|hold off|expired|wrong (?:risk|account|thread)|another account|for discussion|example|sample wording)\b/i.test(
      m.subject,
    ) ||
    m.subject.includes('?')
  )
    return false
  if (inherited(m.subject, lines(s.messages[0]))) return true
  const risk = clean(current(s, 'application')?.insured || s.files.find((f) => f.insured)?.insured || '')
  const bare = clean(m.subject).replace(/^(?:re\s*:\s*)+/, '')
  // A matching thread can use a short account name. The words after it
  // must still be neutral. A different entity or condition disqualifies it.
  const tokens = risk.split(' ')
  const prefixes = tokens.map((_, idx) => tokens.slice(0, idx + 1).join(' ')).reverse()
  const prefix = prefixes.find(
    (k) => k.length >= 5 && (k === bare || bare.startsWith(k + ' ') || bare.startsWith(k + ':')),
  )
  const subject = prefix
    ? bare
        .slice(prefix.length)
        .trim()
        .replace(/^[|:–—/-]\s*/, '')
    : bare
  return (
    !subject ||
    /^(?:(?:written|new|current|broker|client) )?(?:release|approval|permission|authorization|consent|go[- ]ahead|clear to quote|terms|property|property package|quote|property quote|file|submission|your note|your message|update|package|request|renewal|response|schedule|status|confirmation|next steps|instructions|call|our call|follow[- ]?up|your request|correspondence|effective date|renewal quote)$/.test(
      subject,
    )
  )
}
function incidental(s: Submission, m: Message, t: string) {
  if (
    /^(?:yes|ok|okay|confirmed|good morning|good afternoon|good evening|thanks|thank you|regards|best|sincerely|hi|hello|dear)(?: (?:maya|maya chen|team|all|there|again))?$/.test(
      t,
    )
  )
    return true
  const names = [m.from, m.sender, s.messages[0].from, current(s, 'application')?.application?.broker]
  return names.some(
    (name) => name && (sentence(name) === t || (/^[a-z]{3,}$/.test(t) && sentence(name).startsWith(t + ' '))),
  )
}

export type WrittenPermission = { choices: Sentence[]; concern?: Sentence; reason: string }
export function writtenPermission(s: Submission): WrittenPermission {
  const m = s.messages.at(-1)!
  const text = unquoted(lines(m))
  const title = text.find((l) => l.id.endsWith('.S'))
  const stop = (concern: Sentence | undefined, reason: string): WrittenPermission => ({
    choices: [],
    concern,
    reason,
  })
  if (!routineSubject(s, m))
    return stop(
      title,
      'The subject does not clearly match this release. Wait for a direct confirmation on this file.',
    )
  // A note beneath quoted history may be a new restriction. When the
  // quotation boundary is ambiguous, ask for a separate confirmation.
  const all = lines(m).filter((l) => !l.id.endsWith('.S'))
  const boundary = all.findIndex((l) =>
    /^(?:-{2,}\s*(?:original|forwarded)|begin forwarded message:|on .+ wrote:|from:\s+.*[@<])/i.test(l.text),
  )
  if (boundary >= 0) {
    const tail = all.slice(boundary + 1).find((l) => !l.text.startsWith('>'))
    if (tail)
      return stop(
        tail,
        'The new reply and the quoted history are mixed. Wait for a separate written release.',
      )
  }
  const body = text.filter((l) => !l.id.endsWith('.S'))
  const choices: Sentence[] = []
  const extra: Sentence[] = []
  for (const line of body) {
    let direct = false
    for (const part of line.text.split(/(?<=[.!?;])\s+/)) {
      const t = sentence(part)
      if (!t || incidental(s, m, t)) continue
      if (permits(t)) direct = true
      else if (!unaltered.some((r) => r.test(t))) extra.push({ ...line, text: part })
    }
    if (direct) choices.push(line)
  }
  if (!choices.length)
    return stop(
      extra.at(0) ?? body[0],
      'No unconditional written release for the whole submission was found in the new reply.',
    )
  if (extra.length) {
    // A separate correction can accompany a release only when it creates
    // an independent hard stop. Unclear additional instructions stay paused.
    const facts = brokerFacts(s).filter((f) => f.turn === m.number && !f.resolvedBy)
    const changes = valueNotices(s).filter((v) => v.turn === m.number && v.needs.length)
    const blocked = new Set([...facts, ...changes].map((f) => f.line))
    for (const line of extra) {
      if (
        !blocked.has(line.id) ||
        !/\b(?:amount|total|value|tiv|construction|limit|incident|loss|claim|per occurrence)\b/i.test(
          line.text,
        ) ||
        /[?]|\b(?:if|only|when|until|unless|after|before|permission|approval|consent|condition\w*|authori\w*|pending|internal|draft|later|wait|except|do not|don't|previous|instead|hold|proceed|lift|other account|different|once|subject to)\b/i.test(
          line.text,
        )
      )
        return stop(
          line,
          'This reply includes other instructions. Wait for clear written permission covering the full submission.',
        )
    }
  }
  return { choices, reason: '' }
}
