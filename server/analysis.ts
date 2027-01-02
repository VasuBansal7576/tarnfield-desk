import {
  activeFiles,
  source,
  GUIDE,
  PEOPLE,
  usd,
  writerFor,
  type Analysis,
  type Submission,
  type DocumentFile,
  type Source,
  type Finding,
  type Coverage,
} from '../domain/model'
import { effectiveDay } from '../domain/clock'
import { dateOK } from './pdf'
import { brokerPlan } from '../domain/requests'
import { secondReading, specialistTargets } from '../domain/secondLook'
import { brokerFacts, factFindings } from '../domain/brokerFacts'
import { outstandingValues, valueNotices } from '../domain/values'
import { scopeGate, inclusionChoice } from '../domain/scope'

const day = 86_400_000
const ago = (iso: string) => Math.round((Date.parse(GUIDE.asOf) - Date.parse(iso)) / day)
function anniversary(s: string, years: number) {
  const date = String(Number(s.slice(0, 4)) - years).padStart(4, '0') + s.slice(4)
  return dateOK(date) ? date : date.slice(0, 8) + '28'
}
function merge(spans: [string, string][]) {
  const out: [string, string][] = []
  for (const [a, b] of [...spans].sort(([a], [c]) => a.localeCompare(c))) {
    const last = out.at(-1)
    if (!last || last[1] < a) out.push([a, b])
    else if (b > last[1]) last[1] = b
  }
  return out
}
const same = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()
import { unresolved, interests, scopeImpact, reviewedSheet, exclusionOffer } from '../domain/scope'
export { canClearScope, unresolved } from '../domain/scope'
export function checkHistory(files: DocumentFile[], needed: Coverage[], insured: string) {
  const valid = files.filter(
    (f) => f.history && same(f.insured, insured) && dateOK(f.history.issued) && !f.problems.length,
  )
  const ages = valid.map((f) => ago(f.history!.issued))
  const age = ages.length ? Math.max(...ages) : null
  let years: number | null = null
  const issues: { title: string; reason: string; ask: string; refs: Source[]; code: string }[] = []
  const record = (code: string, title: string, reason: string, ask: string, refs: Source[]) => {
    if (!issues.some((i) => i.code === code && i.reason === reason))
      issues.push({ code, title, reason, ask, refs })
  }
  const full =
    'Please send five years of continuous claims history for all requested coverages, issued within the last 90 days.'
  if (!files.length)
    record('missing_history', 'Claims history missing', 'A current five-year loss run is required.', full, [])
  for (const f of valid) {
    const date = f.history!.issued
    if (ago(date) < 0 || ago(date) > GUIDE.maxAge)
      record(
        'stale_history',
        'Updated loss runs needed',
        'Issued ' +
          date +
          '. ' +
          (ago(date) > 0 ? 'The report is ' + ago(date) + ' days old.' : 'The issue date is in the future.'),
        full,
        [source(f, 'issued')],
      )
  }
  for (const line of needed) {
    const matches = valid.filter((f) => f.history!.lines.includes(line))
    const refs = matches.map((f) => source(f, 'start'))
    if (!matches.length) {
      if (valid.length)
        record(
          'scope_history',
          'Missing ' + line + ' history',
          'These loss runs do not cover ' + line + '.',
          'Please add the five-year ' + line + ' loss run issued within the past 90 days.',
          valid.map((f) => source(f, 'lines')),
        )
      years = 0
      continue
    }
    const periods = merge(matches.flatMap((f) => f.history!.spans))
    const last = periods.at(-1)
    if (!last) {
      years = 0
      continue
    }
    const [first, end] = last
    let complete = 0
    while (complete < 100 && anniversary(end, complete + 1) >= first) complete++
    years = years === null ? complete : Math.min(years, complete)
    if (complete < GUIDE.years) {
      const start = anniversary(end, GUIDE.years)
      const missing = periods.length > 1 ? periods.at(-2)![1] : start
      const from = start > missing ? start : missing
      const label = periods.length > 1 ? 'Gap in claims history' : 'Less than five years of history'
      record(
        periods.length > 1 ? 'history_gap' : 'short_history',
        label,
        'The record is incomplete from ' + from + ' to ' + first + '.',
        'Please send the missing claims history from ' +
          from +
          ' to ' +
          first +
          ' for the requested lines, issued in the last 90 days.',
        refs,
      )
    }
    if (ago(end) > 90 && !issues.some((i) => i.code === 'stale_history'))
      record(
        'old_period',
        'Experience period needs updating',
        'The last period ends ' + end + '. This is a separate demo recency check.',
        'Please update the history through the current period.',
        matches.map((f) => source(f, 'end')),
      )
  }
  return { issues, years: valid.length ? years : null, age }
}
export function analyze(s: Submission): Analysis {
  const files = activeFiles(s),
    problems: Finding[] = [],
    exceptions: Finding[] = []
  const apps = files.filter((f) => f.application),
    schedules = files.filter((f) => f.sheet),
    reports = files.filter((f) => f.history)
  const doc = apps.length === 1 ? apps[0] : undefined,
    grid = schedules.length === 1 ? schedules[0] : undefined
  const app = doc?.application,
    sheet = reviewedSheet(s)
  const insured =
    doc?.insured || apps[0]?.insured || grid?.insured || reports[0]?.insured || 'Unidentified applicant'
  const issue = (
    code: string,
    group: Finding['group'],
    title: string,
    detail: string,
    ask: string,
    refs: Source[] = [],
    internal = false,
  ) => {
    problems.push({ code, group, title, detail, ask, refs, internal })
  }
  const flag = (code: string, detail: string, ref: Source) => {
    exceptions.push({
      code,
      group: 'guide',
      title: 'Outside the appetite guide',
      detail,
      refs: [ref],
      ask: '',
      exception: true,
    })
  }
  const checkVersion = (docs: DocumentFile[], name: string) => {
    if (!docs.length)
      issue(
        'missing_' + name,
        'files',
        'Missing ' + name,
        'This file is required to compare insured values.',
        'Please send the current ' + name + '.',
      )
    else if (docs.length > 1)
      issue(
        'versions',
        'files',
        'Select the current ' + name,
        'Different versions are on file. Compare them with the broker’s instructions and record which version to use.',
        '',
        docs.map((f) => source(f, f.sheet?.totalRef || 'value')),
        true,
      )
  }
  checkVersion(apps, 'application')
  const glOnly = app?.lines.length === 1 && app.lines.includes('GL')
  if (!glOnly) checkVersion(schedules, 'location schedule')
  if (
    reports.length > 1 &&
    reports.some((a, i) =>
      reports
        .slice(i + 1)
        .some(
          (b) =>
            a.history!.lines.some((l) => b.history!.lines.includes(l)) &&
            a.history!.spans.some(([x, y]) => b.history!.spans.some(([z, w]) => x < w && z < y)),
        ),
    )
  )
    issue(
      'versions',
      'files',
      'Overlapping loss runs',
      'Select the current report or obtain a consolidated history.',
      '',
      reports.map((f) => source(f, 'issued')),
      true,
    )
  for (const f of files) {
    for (const note of f.concerns ?? []) {
      if (note.kind === 'pause') continue
      const mark = f.marks[note.field]
      const label = f.history ? 'claims report' : 'application'
      const dispute = mark?.disagreement
      if (dispute && f.application) {
        const appearance = dispute.kind === 'appearance'
        const problem = appearance
          ? 'displays ' + dispute.first + ' but the saved field contains ' + dispute.second
          : 'has ' + dispute.second + ' typed over ' + dispute.first
        issue(
          'pdf_disagreement',
          'value',
          'Two totals in one application',
          note.detail,
          'Page ' +
            mark.page +
            ' of the application ' +
            problem +
            '. Which total insured value applies? Please send a corrected application and a matching schedule if the location values changed.',
          [source(f, note.field)],
        )
        continue
      }
      issue(
        'pdf_' + note.kind,
        'files',
        note.kind === 'amount'
          ? 'Another amount needs confirmation'
          : note.kind === 'field'
            ? 'Check the filled form'
            : 'Review a note on the form',
        note.detail,
        note.kind === 'amount'
          ? 'Please confirm the additional amount on page ' +
              mark.page +
              ' of the ' +
              label +
              ' and send corrected documents showing the final figures.'
          : note.kind === 'instruction'
            ? 'Please clarify the note on page ' +
              mark.page +
              ' of the ' +
              label +
              ' and send revised documents reflecting the intended terms.'
            : 'Please send a clean ' +
              label +
              ' with the final entries visible on page ' +
              mark.page +
              ' and no conflicting fields.',
        [source(f, note.field)],
      )
    }
    if (f.insured && doc?.insured && !same(f.insured, doc.insured)) {
      issue(
        'wrong_entity',
        'files',
        'Insured names differ',
        'The ' + (f.history ? 'claims report' : 'supporting file') + ' belongs to a different legal entity.',
        'Please replace the mismatched document with one issued for the legal entity on the application.',
        [source(f, 'insured'), source(doc, 'insured')],
      )
      continue
    }
    if (f.problems.length) {
      const failed = f.kind === 'unsupported'
      issue(
        failed ? 'unsupported' : 'source_check',
        'files',
        failed ? 'Document needs manual review' : 'Check ' + f.name,
        f.problems.join(' '),
        failed
          ? 'Please provide a readable text PDF or XLSX replacement for ' + f.name + '.'
          : f.sheet
            ? 'Please confirm which locations to include and send a corrected schedule with a total covering all included sites.'
            : 'Please confirm the details and provide a corrected copy of ' + f.name + '.',
        [
          source(
            f,
            f.sheet?.totalRef || (f.marks.insured ? 'insured' : (f.concerns?.[0]?.field ?? 'insured')),
          ),
        ],
      )
    }
  }
  if (app && doc) {
    if (glOnly)
      issue(
        'gl_only',
        'files',
        'Manual liability review required',
        'No property coverage was requested. The demo guide has no standalone liability authority. Review the application in the liability workflow.',
        '',
        [source(doc, 'lines')],
        true,
      )
    else if (!app.value && !doc.concerns?.some((n) => doc.marks[n.field]?.disagreement))
      issue(
        'no_amount',
        'value',
        'Insured value missing',
        'The application needs a positive whole USD amount.',
        'Please confirm the total property value on the application.',
        [
          source(
            doc,
            doc.marks.value ? 'value' : (doc.concerns?.find((c) => c.kind === 'field')?.field ?? 'value'),
          ),
        ],
      )
    if (!app.industry)
      issue(
        'missing_activity',
        'files',
        'Business activity missing',
        'The industry must be confirmed.',
        'Please confirm the insured’s business activity.',
      )
    else if (!(GUIDE.activity as readonly string[]).includes(app.industry))
      flag('industry', app.industry + ' is outside the accepted industries.', source(doc, 'industry'))
  }
  if (sheet && grid) {
    if (
      sheet.renewal &&
      doc &&
      app &&
      sheet.renewal.proposed.year !== new Date(effectiveDay(app.term) * day).getUTCFullYear()
    ) {
      issue(
        'term_column',
        'value',
        'Check the renewal year',
        'The application starts on ' +
          app.term +
          ' but the later value column is for ' +
          sheet.renewal.proposed.year +
          '.',
        'Please provide a schedule for the term starting ' +
          app.term +
          ' with the renewal values clearly identified.',
        [source(doc, 'term'), source(grid, sheet.renewal.proposed.header)],
      )
    }
    if (sheet.optionalLastSite && !s.scopeReview?.excluded) {
      const last = sheet.sites.at(-1)!
      const offer = exclusionOffer(s)
      issue(
        'formula_scope',
        'scope',
        'The formula omits a conditional location',
        'Cell ' +
          sheet.totalRef +
          ' shows ' +
          usd(sheet.printed) +
          '. The range excludes ' +
          last.address +
          ' (' +
          usd(last.amount) +
          '). ' +
          (offer
            ? 'The broker appears to exclude this location. A person must confirm the instruction.'
            : 'Confirm inclusion and request a corrected formula if this site belongs on the policy.'),
        offer
          ? ''
          : 'Please confirm whether ' +
              last.address +
              ' and its ' +
              usd(last.amount) +
              ' of value should be included. The schedule subtotal omits this site.',
        [source(grid, sheet.totalRef), source(grid, last.cell)],
        !!offer,
      )
    }
    for (const site of sheet.sites) {
      if (
        !sheet.optionalLastSite &&
        site.scope === 'See email' &&
        (!s.scopeReview || s.scopeReview.turn < grid.mail)
      ) {
        const instruction = inclusionChoice(s, site)
        issue(
          'scope',
          'scope',
          'Check site ' + site.id + ' against the email',
          site.address +
            ' is marked “See email”. Verify inclusion and coverage against the broker’s instructions.',
          instruction ? '' : 'Please confirm which property interests to include at ' + site.address + '.',
          [
            source(grid, site.scopeCell!),
            ...(instruction ? [{ file: 'mail-' + s.messages.length, field: instruction.id }] : []),
          ],
          !!instruction,
        )
      }
      if (!site.amount)
        issue(
          'missing_location_value',
          'locations',
          'Missing value at site ' + site.id,
          site.address + ' has no verified positive amount.',
          'Please add the insured value and component amounts for ' + site.address + '.',
          [source(grid, site.cell)],
        )
      if (!site.state)
        issue(
          'missing_state',
          'locations',
          'State missing at site ' + site.id,
          site.address,
          'Please supply the state for ' + site.address + '.',
          [source(grid, site.stateCell)],
        )
      else if (!(GUIDE.states as readonly string[]).includes(site.state))
        flag(
          'state',
          site.address + ' is in ' + site.state + ', outside the accepted states.',
          source(grid, site.stateCell),
        )
      if (!site.construction)
        issue(
          'missing_construction',
          'locations',
          'Construction missing at site ' + site.id,
          site.address + ' has no building type.',
          'Please confirm the building construction at ' + site.address + ' and update the schedule.',
          [source(grid, site.buildCell)],
        )
      else if (!(GUIDE.construction as readonly string[]).includes(site.construction))
        flag(
          'construction',
          site.address + ' has ' + site.construction.toLowerCase() + ' construction.',
          source(grid, site.buildCell),
        )
    }
    if (!sheet.total && !problems.some((i) => i.group === 'locations'))
      issue(
        'missing_total',
        'value',
        'Check the total',
        'The current schedule cannot be totalled safely.',
        'Please provide a complete schedule in whole USD.',
      )
  }
  if (app?.allocations && doc && grid && sheet) {
    const differences: string[] = []
    const refs: Source[] = []
    for (const limit of app.allocations) {
      const matches = sheet.sites.filter((l) => l.id.split('/')[0].trim() === limit.site)
      const row = matches.length === 1 ? matches[0] : undefined
      if (!row || row.amount !== limit.value) {
        differences.push(
          limit.name +
            ' (site ' +
            limit.site +
            ') is ' +
            usd(limit.value) +
            ' on the application and ' +
            (row ? usd(row.amount) : 'unmatched') +
            ' on the schedule.',
        )
        refs.push(source(doc, limit.field))
        if (row) refs.push(source(grid, row.cell))
      }
    }
    if (differences.length)
      issue(
        'site_conflict',
        'value',
        'Location limits don’t match',
        differences.join(' '),
        differences.join(' ') + ' Please confirm the limit at each location and send corrected forms.',
        refs,
      )
  }
  if (app?.value && sheet?.total && doc && grid && app.value !== sheet.total) {
    problems.unshift({
      code: 'conflict',
      group: 'value',
      title: 'Insured values don’t match',
      detail:
        'The application and location schedule differ by ' + usd(Math.abs(sheet.total - app.value)) + '.',
      ask:
        'The application lists ' +
        usd(app.value) +
        ', while the locations total ' +
        usd(sheet.total) +
        '. Which total insured value is correct? Please send the corrected application or schedule so the two agree.',
      refs: [source(doc, 'value'), source(grid, sheet.totalRef)],
    })
  }
  if (exclusionOffer(s)) {
    const conflict = problems.find((p) => p.code === 'conflict')
    if (conflict) conflict.internal = true
  }
  const claims = checkHistory(reports, app?.lines || ['Property', 'GL'], insured)
  for (const h of claims.issues) issue(h.code, 'history', h.title, h.reason, h.ask, h.refs)
  const open = unresolved(s)
  const notices = outstandingValues(s)
  for (const notice of notices) {
    const where = notice.address ?? 'the total insured value'
    const delta = notice.proposed - notice.previous
    const cost = usd(Math.abs(delta)) + (delta > 0 ? ' higher' : ' lower')
    const level = PEOPLE[writerFor(notice.proposed)].title.toLowerCase()
    const detail =
      where +
      ' changes from ' +
      usd(notice.filed) +
      ' to ' +
      usd(notice.requested) +
      ' in the broker’s message. The resulting total would be ' +
      usd(notice.proposed) +
      ' (' +
      cost +
      '), requiring ' +
      level +
      ' authority. This is an estimate pending corrected forms.'
    const docs = notice.needs.map((kind) => {
      const schedule = kind === 'schedule'
      const ask = schedule
        ? 'Please send a corrected schedule. For ' +
          where +
          ', should we use ' +
          usd(notice.filed) +
          ' (schedule) or ' +
          usd(notice.requested) +
          ' (email)?'
        : 'Please send the revised application with the total for all locations.'
      return {
        id: 'correction-' + notice.line + '-' + kind,
        group: 'value' as const,
        title: schedule ? 'Revised location schedule' : 'Revised application',
        ask,
        refs: [
          { file: 'mail-' + notice.turn, field: notice.line },
          ...(!schedule && doc ? [source(doc, 'value')] : [notice.source]),
        ],
      }
    })
    issue(
      'broker_value',
      'value',
      'Broker correction needs supporting forms',
      detail,
      notice.comparing ? '' : docs.map((q) => q.ask).join(' '),
      [
        { file: 'mail-' + notice.turn, field: notice.line },
        notice.source,
        ...(doc ? [source(doc, 'value')] : []),
      ],
      notice.comparing,
    )
    problems[problems.length - 1].questions = docs.reverse()
  }
  if (notices.length) for (const item of problems) if (item.code === 'conflict') item.internal = true
  const statements = brokerFacts(s)
  const facts = factFindings(statements)
  problems.push(...facts)
  const extra = secondReading(
    s,
    new Set([
      ...statements.map((x) => x.line),
      ...valueNotices(s).map((x) => x.line),
      ...(s.release ? [s.release.line] : []),
    ]),
  )
  if (extra) problems.push(extra)
  for (const x of statements.filter((t) => t.code === 'broker_operations' && t.resolvedBy)) {
    if (!exceptions.some((e) => e.code === 'occupancy_review'))
      flag(
        'occupancy_review',
        'An occupancy or operations disclosure needs a senior referral. Review the broker confirmation and specialist findings.',
        x.refs[0],
      )
  }
  const otherFlags = open.filter(
    (m) =>
      m.reading.intent === 'hold' ||
      (!notices.some((n) => n.turn === m.number) &&
        (m.reading.intent === 'change' ||
          !facts.some((f) => f.refs.some((r) => r.file === 'mail-' + m.number)))),
  )
  if (otherFlags.length) {
    const signal = otherFlags.find((m) => m.reading.intent === 'hold') ?? otherFlags.at(-1)!
    const isHold = signal.reading.intent === 'hold',
      manual = signal.reading.intent === 'manual'
    const impact = scopeImpact(s)
    const readyToCheck = scopeGate(s).allowed
    const coveredByValueRequest =
      problems.some((p) => p.code === 'conflict') &&
      /\b(?:no final (?:answer|number)|checking (?:the )?(?:property|total|numbers?))\b/i.test(signal.body)
    issue(
      'scope',
      'scope',
      isHold
        ? 'Broker requested a pause'
        : manual
          ? 'Review the broker message'
          : 'Confirm the requested coverage',
      signal.reading.explanation,
      isHold || manual || readyToCheck || coveredByValueRequest
        ? ''
        : impact
          ? 'Please confirm whether to remove the ' +
            interests[impact.component] +
            ' at ' +
            impact.site +
            '. The submitted forms still include it. Please send a revised application and location schedule reflecting the coverage you want.'
          : 'Please confirm the property coverage changes in your message and provide an updated application and schedule where needed.',
      [signal.reading.attachment ?? { file: 'mail-' + signal.number, field: signal.reading.lines[0] || '' }],
      isHold || manual || readyToCheck || coveredByValueRequest,
    )
  }
  const specialist = specialistTargets(s, { problems, statements })
  if (specialist?.kind === 'operations')
    for (const p of problems.filter((x) => x.code === 'broker_operations')) {
      p.internal = true
      p.ask = ''
      p.detail =
        'The broker confirmed the vacancy in writing. Have a second reader verify the reply and retain the exception for senior review.'
    }
  const amount = problems.length || !app?.value || app.value !== sheet?.total ? null : app.value
  const minimum = amount ? writerFor(amount) : null
  // The saved recommendation describes this evidence revision. The live
  // queue recomputes follow-up eligibility from the server clock.
  const plan = brokerPlan(
    s,
    Math.max(s.updated, s.messages.at(-1)?.receivedAt ?? 0, s.sent.at(-1)?.time ?? 0),
    { problems, insured },
  )
  const isHeld = open.some((m) => m.reading.intent === 'hold')
  const recommendation = glOnly
    ? 'Request a manual liability review. No property quote authority applies.'
    : isHeld
      ? 'Keep this file paused until the broker releases it.'
      : specialist
        ? specialist.kind === 'operations'
          ? 'Ask an underwriter to review the written vacancy confirmation. A senior must assess the exception.'
          : 'Ask a second reader to check the unfamiliar wording before contact or handoff.'
        : problems.length
          ? (problems.some((p) => p.code === 'versions')
              ? 'Compare the document versions and record which apply.'
              : plan.toAsk.length
                ? 'Ask the broker to resolve the open items before handoff.'
                : plan.deferred
                  ? 'Wait for the outstanding broker reply. Check the follow-up date before sending another request.'
                  : 'Complete the manual checks before handoff.') +
            (exceptions.length ? ' Keep the guide exception visible.' : '')
          : exceptions.length
            ? 'A human referral is required for the guide exception' +
              (minimum === 'chief' ? '. Only the chief has enough value authority.' : '.')
            : minimum === 'underwriter'
              ? 'Within the demo guide. An underwriter can consider a quote after verification.'
              : 'The value exceeds ' +
                (minimum === 'chief' ? '$50M' : '$10M') +
                '. An underwriter should refer to the ' +
                (minimum === 'chief' ? 'chief' : 'senior underwriter') +
                '.'
  const draft = plan.draft || plan.scheduledDraft
  const checks = [
    {
      name: 'Intake',
      result: files.some((x) => x.kind === 'unsupported') ? 'review' : 'complete',
      detail:
        files.length +
        ' current documents, ' +
        s.messages.length +
        ' incoming messages. Duplicate files are counted once.',
    },
    {
      name: 'Broker instructions',
      result: extra || open.length || facts.length || notices.length ? 'review' : 'complete',
      detail:
        s.messages.at(-1)!.reading.version +
        ' · ' +
        (extra
          ? extra.detail
          : facts.length
            ? facts.length + ' broker statements need confirmation.'
            : open.length
              ? open.length + ' instruction(s) need review.'
              : 'Read the source message before handoff.'),
    },
    {
      name: 'Value reconciliation',
      result: amount ? 'complete' : 'review',
      detail:
        'Application ' +
        usd(app?.value) +
        ' / schedule ' +
        usd(sheet?.total) +
        '. ' +
        (amount ? 'The totals agree.' : 'The value is unconfirmed.'),
    },
    {
      name: 'Loss history',
      result:
        claims.issues.length || problems.some((p) => p.code === 'wrong_entity' || p.code === 'versions')
          ? 'review'
          : 'complete',
      detail:
        claims.years == null
          ? 'No usable history.'
          : claims.years + ' continuous years. Oldest report age ' + claims.age + ' days.',
    },
    {
      name: 'Appetite & authority',
      result: exceptions.length ? 'exception' : minimum ? 'complete' : 'review',
      detail: recommendation,
    },
  ]
  return {
    insured,
    ...(statements.length ? { statements } : {}),
    problems,
    exceptions,
    amount,
    minimum,
    recommendation,
    guide: GUIDE.version,
    asOf: GUIDE.asOf,
    draft,
    ...(plan.scheduledDraft ? { draftReviewOn: plan.reviewDay } : {}),
    historyYears: claims.years,
    age: claims.age,
    checks,
  }
}
