/** Exercise the real MIME reader, case actions, next-move selector and policy export.
 * Steps represent human test actions. No language service or broker is contacted. */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { remainingLines } from '../domain/secondLook'
import { journeys, staffChecks, type CasePath } from '../tests/fixtures/journeys'
import { act, openSubmission, receive, validateTrail } from '../server/workflow'
import { activeFiles, current, DeskError, type Role, type Snapshot, lines } from '../domain/model'
import { brokerPlan } from '../domain/requests'
import { scopeGate, releaseChoices, exclusionOffer, supportingLines } from '../domain/scope'
import { policyRecord } from '../domain/policy'
import { nextMove } from '../desk/shared'
import { briefFor, missingCitations } from '../domain/brief'
const load = (key: string) => readFileSync('public/samples/' + key + '.eml')
const note = 'Test reviewer compared the current evidence to the broker’s written confirmation.'
const decision = {
  type: 'decision',
  action: 'quote',
  reason: 'The reviewer checked the guide and supported the requested terms.',
  approve: true,
}
const week = 7 * 86400000
async function exercise(path: CasePath, index: number) {
  const checks: string[] = [],
    failures: string[] = [],
    log: Snapshot[] = [],
    trace: {
      revision: number
      stage: string
      task: string
      event: string
      amount: number | null
      requests: string[]
      actor: string
      owner: string
      cue: string
      problems: string[]
      basis: string
      questions: string[]
    }[] = []
  let time = Date.parse('2026-12-18T16:00:00Z')
  const currentSnap = () => log.at(-1)!
  const state = () => currentSnap().state
  const task = () => nextMove(state(), state().owner, time).key
  const result = (ok: boolean, name: string) => {
    checks.push(name)
    if (!ok) failures.push(name)
  }
  const keep = (snap: Snapshot) => {
    log.push(snap)
    trace.push({
      revision: state().rev,
      stage: state().stage,
      task: task(),
      event: snap.event.title,
      amount: state().analysis.amount,
      actor: snap.event.actor,
      owner: state().owner,
      cue: nextMove(state(), state().owner, time).label,
      problems: state().analysis.problems.map((p) => p.title),
      basis: state().analysis.recommendation,
      questions:
        state()
          .sent.find((s) => s.time === snap.event.time)
          ?.questions?.map((q) => q.ask) ?? [],
      requests: brokerPlan(state(), time).toAsk.map((q) => q.title),
    })
  }
  const apply = async (action: unknown, role: Role = state().owner) =>
    keep(await act(currentSnap(), action, role, (time += 60000)))
  const rejected = async (action: unknown, name: string, role: Role = state().owner) => {
    try {
      await act(currentSnap(), action, role, time + 1)
      result(false, name)
    } catch (e) {
      if (!(e instanceof DeskError)) throw e
      result(true, name)
    }
  }
  const hand = (value: number) => {
    const s = state(),
      m = s.messages.at(-1)!
    const available = supportingLines(m).filter((x) => !x.id.endsWith('.S'))
    const evidence =
      s.scopeReview?.turn === m.number
        ? s.scopeReview.line
        : (available.find((x) => m.reading.lines.includes(x.id)) ?? available[0])?.id
    assert.ok(evidence, 'No supporting evidence in this test packet')
    return {
      type: 'handoff',
      approve: true,
      value,
      reading: m.reading.intent === 'same' ? 'same' : 'other',
      note,
      line: evidence,
    }
  }
  const blocked = async () => {
    result(
      !state().verification && state().analysis.amount === null && state().analysis.minimum === null,
      'No verified amount or authority on a blocked case',
    )
    await rejected(
      hand(current(state(), 'application')?.application?.value ?? 10_000_000),
      'Inattentive handoff denied',
      'assistant',
    )
  }
  const handoff = async (amount: number) => {
    const s = state()
    result(task() === 'handoff' && s.analysis.amount === amount, 'Correct verified amount for handoff')
    result(!brokerPlan(s, time).draft, 'No unnecessary request on a ready file')
    const mailReview = staffChecks[path.first]
    assert.deepEqual(
      remainingLines(s).map((r) => r.ref.field),
      mailReview?.lines ?? [],
      'Unexpected unread text for ' + path.first,
    )
    const evidence = mailReview ? { mailReview } : {}
    if (mailReview) await rejected(hand(amount), 'Unexplained broker text denied')
    await rejected({ ...hand(amount + 1), ...evidence }, 'One dollar error denied')
    await apply({ ...hand(amount), ...evidence }, 'assistant')
    result(
      state().stage === 'underwriting' && state().owner === 'underwriter' && !state().decisions.length,
      'Human-only underwriting queue',
    )
    result(!!state().verification?.brief, 'Decision brief attached')
    const brief = state().verification!.brief!
    assert.deepEqual(brief, briefFor(state(), state().verification!.evidence))
    const missing = missingCitations(state(), brief)
    result(
      missing.length === 0,
      'All source links resolve' +
        (missing.length ? ' · ' + missing.map((x) => x.source.field).join(', ') : ''),
    )
  }
  try {
    keep(await openSubmission(load(path.first), 'TF-W' + index, time))
    for (const step of path.steps) {
      const [taskName, expected] = step.split(':')
      if (taskName === 'ask' || taskName === 'remind') {
        if (taskName === 'remind') time += week
        const plan = brokerPlan(state(), time)
        result(
          task() === 'draft' && !!plan.draft && plan.reminder === (taskName === 'remind'),
          'Right communication at the right time',
        )
        result(
          plan.toAsk
            .map((q) => q.group)
            .sort()
            .join(',') === expected.split(',').sort().join(','),
          'Only expected questions in draft',
        )
        if (taskName === 'remind')
          result(
            !/construction|corrected schedule|revised location schedule/i.test(plan.draft),
            'Reminder excludes resolved items',
          )
        await blocked()
        await apply({ type: 'send', body: plan.draft, approve: true })
        await rejected({ type: 'send', body: plan.draft, approve: true }, 'Immediate duplicate denied')
      } else if (taskName === 'wait' || taskName === 'promise') {
        const plan = brokerPlan(state(), time)
        result(task() === 'reply' && !plan.draft, 'No premature reminder')
        if (taskName === 'promise')
          result(
            plan.promised && plan.resolved === 1 && plan.open === 1,
            'Partial reply keeps exactly one promised file open',
          )
        await blocked()
      } else if (taskName === 'hand') {
        await handoff(path.first === 'T08' ? 4_000_000 : 10_000_000)
      } else if (taskName === 'return') {
        await apply({ type: 'return', reason: note }, 'underwriter')
        result(!state().verification && state().owner === 'assistant', 'Return removes old authority')
      } else if (taskName === 'manual') {
        result(task() === 'manual', 'Manual referral is separate from decision authority')
        await blocked()
        await apply({ type: 'manual', approve: true, reason: note })
        await rejected(decision, 'No decision in manual review', 'underwriter')
      } else if (taskName === 'select') {
        result(task() === 'versions', 'Compare replacements before attempting any request')
        await blocked()
        const s = state(),
          files = activeFiles(s)
        const pairs = files
          .filter((x) => x.mail === s.messages.length)
          .flatMap((n) =>
            files
              .filter((o) => o.mail < n.mail && o.kind === n.kind)
              .map((o) => ({ old: o.id, current: n.id })),
          )
        const count = s.files.length
        await apply({ type: 'select', pairs, reason: note })
        result(
          state().files.length === count && pairs.every((x) => state().retired.includes(x.old)),
          'Previous copies retained',
        )
      } else if (taskName === 'pause') {
        const s = state()
        result(
          task() === 'reply' && !s.analysis.draft && s.messages.some((m) => m.reading.intent === 'hold'),
          'Pause detected with no broker draft',
        )
        await blocked()
        await rejected(
          { type: 'scope', line: 'M' + s.messages.length + '.1', reason: note, approve: true },
          'No false release',
        )
        await rejected(
          { type: 'send', body: 'Can we continue underwriting this file?', approve: true },
          'No contact during pause',
        )
      } else if (taskName === 'confirm' || taskName === 'exclude' || taskName === 'release') {
        result(
          task() === 'scope' && !brokerPlan(state(), time).draft,
          'Ask for human scope check without unnecessary broker mail',
        )
        await blocked()
        const offer = exclusionOffer(state())
        const line = taskName === 'release' ? releaseChoices(state())[0] : scopeGate(state()).choices[0]
        assert.ok(line, 'No supporting line for confirmation')
        await apply({
          type: taskName === 'release' ? 'release' : 'scope',
          line: line.id,
          reason: note,
          approve: true,
          ...(offer ? { exclude: offer.site.id } : {}),
        })
      } else if (taskName === 'unresolved') await blocked()
      else {
        const previous = state()
        keep(await receive(currentSnap(), load(step), 'assistant', (time += 3_600_000)))
        result(
          !state().verification &&
            state().messages.length === previous.messages.length + 1 &&
            state().decisions.length === previous.decisions.length,
          'Reply restarts checks without a decision',
        )
      }
    }
    if (path.value && path.owner) {
      result(!!state().analysis.exceptions.length === !!path.exception, 'Guide exception recognized')
      await handoff(path.value)
      if (path.owner !== 'underwriter') {
        await rejected(decision, 'Lower authority quote denied')
        if (path.exception)
          await rejected({ ...decision, action: 'decline' }, 'No exception decline before referral')
        await apply({
          ...decision,
          action: 'refer',
          to: path.owner,
          reason: 'Human referral for the amount or documented guide exception.',
        })
        result(state().owner === path.owner, 'Correct human referral target')
      }
      if (path.exception && path.decision !== 'decline')
        await rejected(decision, 'No implicit exception approval')
      await apply({
        ...decision,
        action: path.decision ?? 'quote',
        ...(path.exception && path.decision !== 'decline'
          ? { exceptionApproval: 'Senior reviewed this specific guide deviation.' }
          : {}),
      })
      const receipt = policyRecord(state())
      result(
        receipt.decision.role === path.owner &&
          receipt.decision.outcome === (path.decision ?? 'quote') &&
          receipt.totalInsuredValue === path.value &&
          receipt.locations.reduce((n, r) => n + (r.propertyUSD ?? 0), 0) === path.value,
        'Correct owner, value, locations and decision in policy export',
      )
      await rejected(decision, 'No second final decision')
    } else result(!state().verification && !state().decisions.length, 'Pending evidence kept unresolved')
    result(await validateTrail(JSON.parse(JSON.stringify(log))), 'Full audit chain survives replay')
  } catch (e) {
    failures.push(e instanceof Error ? e.message : 'unexpected error')
  }
  return {
    title: path.title,
    case: path.first,
    expected: path,
    passed: !failures.length,
    checks: checks.length,
    assertions: checks,
    failures,
    trace,
    messages:
      log.at(-1)?.state.messages.map((m) => ({ number: m.number, lines: lines(m), reading: m.reading })) ??
      [],
  }
}
const results = []
for (const [i, p] of journeys.entries()) results.push(await exercise(p, i))
const messages = results.flatMap((x) => x.messages)
const total = {
  journeys: results.length,
  messageEvents: messages.length,
  recorded: messages.filter((m) => m.reading.method === 'astra-cache').length,
  modelAttempts: messages.filter((m) => m.reading.modelAttempted).length,
  passed: results.filter((x) => x.passed).length,
  checks: results.reduce((n, x) => n + x.checks, 0),
  revisions: results.reduce((n, x) => n + x.trace.length, 0),
  incorrectHandoffs: results.filter((x) => x.failures.some((f) => /handoff|authority|dollar/i.test(f)))
    .length,
  requestErrors: results.filter((x) =>
    x.failures.some((f) => /question|request|reminder|communication|contact/i.test(f)),
  ).length,
}
mkdirSync('work/replay', { recursive: true })
writeFileSync('work/replay/journeys.json', JSON.stringify({ total, results }, null, 2) + '\n')
console.log(total)
for (const x of results.filter((x) => !x.passed)) console.log(x.title, x.failures)
assert.equal(total.passed, total.journeys)
assert.equal(
  total.modelAttempts + total.recorded,
  0,
  'The workflow regression must run without recorded or live proposals.',
)
