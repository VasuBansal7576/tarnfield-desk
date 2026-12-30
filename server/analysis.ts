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
import { dateOK } from './pdf'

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
    if (f.insured && doc && !same(f.insured, doc.insured)) {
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
        [source(f, f.sheet?.totalRef || 'insured')],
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
    else if (!app.value)
      issue(
        'no_amount',
        'value',
        'Insured value missing',
        'The application needs a positive whole USD amount.',
        'Please confirm the total property value on the application.',
        [source(doc, 'value')],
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
        issue(
          'scope',
          'scope',
          'Check site ' + site.id + ' against the email',
          site.address +
            ' is marked “See email”. Verify inclusion and coverage against the broker’s instructions.',
          'Please confirm which property interests to include at ' + site.address + '.',
          [source(grid, site.scopeCell!)],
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
  if (open.length) {
    const signal = open.find((m) => m.reading.intent === 'hold') ?? open.at(-1)!
    const isHold = signal.reading.intent === 'hold',
      manual = signal.reading.intent === 'manual'
    const impact = scopeImpact(s)
    issue(
      'scope',
      'scope',
      isHold
        ? 'Broker requested a pause'
        : manual
          ? 'Review the broker message'
          : 'Confirm the requested coverage',
      signal.reading.explanation,
      isHold || manual
        ? ''
        : impact
          ? 'Please confirm whether to remove the ' +
            interests[impact.component] +
            ' at ' +
            impact.site +
            '. The submitted forms still include it. Please send a revised application and location schedule reflecting the coverage you want.'
          : 'Please confirm the property coverage changes in your message and provide an updated application and schedule where needed.',
      [{ file: 'mail-' + signal.number, field: signal.reading.lines[0] || '' }],
      isHold || manual,
    )
  }
  const amount = problems.length || !app?.value || app.value !== sheet?.total ? null : app.value
  const minimum = amount ? writerFor(amount) : null
  const external = problems.filter((x) => x.ask && !x.internal)
  const asks = Array.from(new Set(external.map((p) => p.ask)))
  const isHeld = open.some((m) => m.reading.intent === 'hold')
  const recommendation = glOnly
    ? 'Request a manual liability review. No property quote authority applies.'
    : isHeld
      ? 'Keep this file paused until the broker releases it.'
      : problems.length
        ? (problems.some((p) => p.code === 'versions')
            ? 'Compare the document versions and record which apply.'
            : asks.length
              ? 'Ask the broker to resolve the open items before handoff.'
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
  const first = s.messages[0].from.split(' ')[0]
  const intro = first && !first.endsWith('.') ? 'Hi ' + first + ',' : 'Hello,'
  const draft =
    asks.length && !isHeld
      ? [
          intro,
          'Thanks for sending the submission for ' +
            insured +
            '. Could you help us with ' +
            (asks.length === 1 ? 'one item?' : 'these items?'),
          asks.map((a, i) => (asks.length === 1 ? a : i + 1 + '. ' + a)).join('\n'),
          'Once we have this, we can continue the review.',
          'Thank you,\n' + PEOPLE.assistant.name + '\nTarnfield Commercial Insurance',
        ].join('\n\n')
      : ''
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
      result: open.length ? 'review' : 'complete',
      detail:
        s.messages.at(-1)!.reading.version +
        ' · ' +
        (open.length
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
    problems,
    exceptions,
    amount,
    minimum,
    recommendation,
    guide: GUIDE.version,
    asOf: GUIDE.asOf,
    draft,
    historyYears: claims.years,
    age: claims.age,
    checks,
  }
}
