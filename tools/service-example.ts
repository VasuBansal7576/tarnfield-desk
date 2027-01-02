/** A counterexample for the pilot. We control the dates and minutes, then
 * execute the real workflow. Do not treat them as observed human performance. */
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { act, openSubmission, receive, validateTrail } from '../server/workflow'
import { type Snapshot, type Role } from '../domain/model'
import { brokerPlan } from '../domain/requests'
import { effortSummary, type Effort } from '../domain/effort'
import { verifyDeliveries, packageFor } from '../domain/transfers'

const when = (stamp: string) => Date.parse('2026-12-' + stamp.replace(' ', 'T') + ':00-05:00')
const asOf = when('31 16:00')
const file = (key: string) => readFileSync('public/samples/' + key + '.eml')

export async function buildServiceExample() {
  const ledger: Snapshot[][] = []
  const visits: Effort[] = []
  let log: Snapshot[] = []
  const now = () => log.at(-1)!.state
  async function open(sample: string, time: string) {
    log = [
      await openSubmission(
        file(sample),
        'DAY-' + String(ledger.length + 1).padStart(2, '0'),
        when(time),
        sample,
      ),
    ]
    ledger.push(log)
  }
  const spend = (minutes: number) => {
    const s = now()
    visits.push({ caseId: s.id, role: s.owner, revision: s.rev, ms: minutes * 60000, opens: 0, clicks: 0 })
  }
  const step = async (at: string, action: unknown, minutes: number) => {
    spend(minutes)
    log.push(await act(log.at(-1)!, action, now().owner, when(at)))
  }
  const add = async (at: string, key: string) => {
    log.push(await receive(log.at(-1)!, file(key), 'assistant', when(at), key))
  }
  const ask = (time: string) =>
    step(time, { type: 'send', body: brokerPlan(now(), when(time)).draft, approve: true }, 5)
  const hand = (at: string, value: number, line = 'M1.3') =>
    step(
      at,
      {
        type: 'handoff',
        value,
        line,
        reading: 'same',
        note: 'The named insured, locations and current claims match the packet.',
        approve: true,
        ...(value === 30000000
          ? {
              mailReview: {
                lines: ['M1.4'],
                reason: 'The open water claim matches the report and needs senior review.',
              },
            }
          : {}),
      },
      8,
    )
  const decide = (at: string, action: 'quote' | 'refer' | 'decline', minutes: number, reason: string) =>
    step(
      at,
      {
        type: 'decision',
        action,
        reason,
        approve: true,
        ...(action === 'refer' ? { to: 'senior' } : {}),
      },
      minutes,
    )
  const answer = (at: string, minutes: number, note = '') =>
    step(at, { type: 'notify', receipt: now().decisions.at(-1)!.receipt, note, approve: true }, minutes)

  await open('N01', '30 09:10')
  await hand('30 09:27', 8400000)
  await decide(
    '30 10:21',
    'quote',
    7,
    'Two covered locations reconcile to $8.4M. I reviewed the closed claim.',
  )
  await answer('30 10:32', 2)

  await open('N02', '30 09:22')
  await hand('30 10:30', 30000000)
  await decide(
    '30 11:00',
    'refer',
    4,
    'The locations fit our guide. The $30M value requires senior authority.',
  )
  await decide(
    '30 13:05',
    'quote',
    14,
    'I reviewed the open loss and confirmed both sites in thousands. Within my $50M limit.',
  )
  await answer('30 13:12', 3)

  await open('N05', '30 09:38')
  await hand('30 10:12', 6350000)
  await decide('30 11:11', 'refer', 4, 'The Peoria location needs a state exception even at $6.35M.')
  await decide('30 15:40', 'decline', 5, 'I cannot approve the Illinois exception for this location.')
  await answer('31 09:05', 1, 'We cannot offer terms for the Illinois location on this submission.')

  await open('T02', '30 10:47')
  await hand('30 11:18', 10000000)
  spend(2)
  await add('30 12:10', 'T02C')
  await ask('30 12:43')

  await open('N04', '30 11:30')
  await ask('30 11:55')

  await open('N06', '30 12:01')
  await ask('30 12:26')
  await add('31 09:40', 'N06R')
  const [old, current] = now().files.filter((f) => f.history)
  await step(
    '31 10:02',
    {
      type: 'select',
      pairs: [{ old: old.id, current: current.id }],
      reason: 'The new report covers the same dates with a current issue date.',
    },
    3,
  )
  await hand('31 10:47', 9300000, 'M2.1')
  await decide('31 11:43', 'quote', 4, 'The revised report and $9.3M schedule meet the requirements.')
  await answer('31 11:50', 1)

  await open('M01B-1', '31 12:11')
  await step(
    '31 12:38',
    {
      type: 'manual',
      approve: true,
      reason: 'Confirm the intended scope for Dayton after the sale and leaseback.',
    },
    7,
  )
  spend(4)

  await open('T08', '31 13:27')
  await hand('31 14:00', 4000000)
  await decide(
    '31 14:20',
    'quote',
    5,
    'The filed locations total $4M and are within the demonstration guide.',
  )

  for (const history of ledger) {
    assert.equal(await validateTrail(history), true)
    await verifyDeliveries(
      history,
      history.flatMap(({ event: e, state }) =>
        e.transfer ? [{ source: e.digest, payload: packageFor(state, e.transfer) }] : [],
      ),
    )
    for (const [i, { state: s, event: e }] of history.entries()) {
      const limit = history[i + 1]?.event.time ?? asOf
      const v = visits.find((t) => t.caseId === s.id && t.revision === s.rev)
      if (v) assert.ok(v.ms <= limit - e.time, 'Activity cannot exceed elapsed time for a revision')
    }
  }
  const desk = {
    run: 'example',
    role: 'assistant' as Role,
    serverTime: asOf,
    samples: [],
    items: ledger.map((h) => h.at(-1)!.state),
    events: ledger.flatMap((h) => h.map((s) => s.event)),
  }
  const stats = effortSummary(desk, visits, asOf)
  const rows = stats.rows.map((row) => {
    const history = ledger.find((h) => h[0].state.id === row.id)!
    const last = history.at(-1)!.state
    return {
      ...row,
      owner: last.owner,
      stage: last.stage,
      sample: history[0].state.example,
      amount: last.analysis.amount,
      timeline: history.map(({ state: s, event: e }) => ({
        revision: s.rev,
        time: e.time,
        label: e.title,
        role: e.by,
        receipt: e.transfer?.reference ?? null,
        kind: e.transfer?.kind ?? null,
        id: e.digest,
        work: e.work ?? null,
        minutes: (visits.find((v) => v.caseId === s.id && v.revision === s.rev)?.ms ?? 0) / 60000,
      })),
    }
  })
  return { simulated: true, asOf, goals: stats.goals, rows }
}
