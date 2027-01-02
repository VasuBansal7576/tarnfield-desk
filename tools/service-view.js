/** Inlined after the lab's shared helpers. Never execute file contents. */
export function pilot() {
  section(
    'Did complete submissions get an answer that day?',
    'Also check how much underwriting time went to business the team wants. The desk’s guide is a starting assumption. A second reviewer can challenge it here.',
  )
  const money = (n) => (n === null ? '—' : n > 0 && n < 0.01 ? '<$0.01' : '$' + fmt(n))
  const fmt = (n) => (n == null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 2 }))
  const percent = (n) => (n == null ? '—' : fmt(n * 100) + '%')
  const time = (ms) => (ms ? (ms < 60000 ? fmt(ms / 1000) + ' sec' : fmt(ms / 60000) + ' min') : '0 min')
  const field = (id, title, val = '', hint = 'Unknown') =>
    `<label>${esc(title)}<input type="number" min="0" step="${id === 'volume' ? '1' : 'any'}" max="1000000" id="${id}" value="${val}" placeholder="${hint}"></label>`
  $('content').innerHTML =
    `<article class="panel pad stack shift-panel">
    <div class="row shift-head"><div><div class="eyebrow">Month one · Review the two goals</div><h2 id="service-source"></h2></div><button class="try" id="show-shift">Use the example ↗</button></div>
    <div class="note amber" id="service-limit"></div>
    <div id="service-stats" class="stack"></div>
    <div>
    <label for="observations"><b>Open your own desk measurements</b></label>
    <p>In Activity, use Export measurements. Only files received in your workspace enter the two goals. A time export covers a single tab and is editable. Opening a new file replaces unsaved ratings here.</p>
    <input type="file" accept="application/json,.json" id="observations" style="margin-top:10px;max-width:100%">
    <div id="load-error" role="alert"></div></div>
  </article>
  <section class="panel pad stack" id="costs">
    <div><div class="eyebrow">Cost assumptions · USD</div><h2>What would a month cost?</h2>
    <p>The local desk makes zero paid model calls. Enter expected usage for a private reader, including retries. No vendor rate, hosting bill or client budget was supplied.</p></div>
    <div class="fields">${field('volume', 'Files per month', 1200)}${field('base', 'Assistant min now', 45)}${field('new', 'Min in pilot')}${field('calls', 'Calls per file', 0)}${field('price', 'USD per call')}${field('fixed', 'Other USD / month')}</div>
    <div id="forecast" aria-live="polite"></div>
    <p>Other spend can include hosting, storage, monitoring and support. Blank means unknown. Potential hours equal volume times the difference in minutes divided by 60. Time freed is capacity. A dollar return would need measured costs and commercial outcomes.</p>
  </section>
  <section class="panel pad stack">
    <div class="eyebrow">Before expanding beyond one broker team</div>
    <h2>Compare the same business under both processes</h2>
    <p>For one month, assign comparable arrivals to the existing process and a supervised trial. Balance arrival time, broker, coverages, complexity and required authority. Use the same mailbox timestamps and the same response definition in both groups. Include every complete arrival, even cases still waiting.</p>
    <p>Have a second underwriter label whether the business is wanted from the source material before seeing any recommendation. Check exceptions, every in-guide decline, unclassified work and a sample of ordinary cases. Verify that more time on target risks does not come from missing other deadlines.</p>
    <p>Stop for any wrong insured value reaching a decision, a missed mandatory referral or an audit gap. Track broker follow-ups, rework, guide-fit declines, quote offers, later binds and cost per file. Assistant minutes are a supporting measure.</p>
  </section>` +
    practice.intro() +
    pack(
      'Optional reader routing',
      `<div class="stack"><h2>Which messages would reach the reader?</h2><div class="bars">${[
        ['Intake', D.test.intake],
        ['Difficult documents', D.test.field],
        ['Language stress set', L],
      ]
        .map(([label, rows]) => bar(label, rows.filter((x) => x.optionalCall).length, rows.length))
        .join('')}</div>
  <p>These counts use a fake provider with stored readings disabled. The three sets have different difficulty. They cannot estimate a production call rate. No API payment or live model call occurred.</p></div>`,
    )
  practice.bind()
  const num = (k) => {
    const x = $(k)
    return x.value && x.validity.valid && Number.isFinite(x.valueAsNumber) ? x.valueAsNumber : null
  }
  function refresh() {
    const f = pilotTools.forecast(...['volume', 'base', 'new', 'calls', 'price', 'fixed'].map(num))
    $('forecast').innerHTML =
      metrics([
        [fmt(f.before), 'Assistant hours now'],
        [fmt(f.saved), 'Potential hours freed'],
        [money(f.model), 'Model spend'],
        [money(f.total), 'Monthly spend'],
        [money(f.unit), 'Spend per file'],
      ]) +
      '<p style="margin-top:12px">' +
      (f.count === null ? 'Enter expected call volume.' : fmt(f.count) + ' model calls per month.') +
      (f.total === null ? ' Total spend needs all relevant inputs.' : '') +
      '</p>'
  }
  document.querySelectorAll('#costs input').forEach((x) => (x.oninput = refresh))
  refresh()
  const stateName = {
    sameDay: 'Same day',
    due: 'Due today',
    late: 'Answered late',
    overdue: 'Overdue',
    unavailable: 'No clock',
  }
  const activeName = {
    guide: 'Within guide',
    exception: 'Exception',
    manual: 'Manual check',
    unknown: 'Unclassified',
  }
  const serviceDate = (t) =>
    t == null
      ? '—'
      : new Date(t).toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          timeZone: 'America/New_York',
        })
  const matchRows = (entries, which) => entries.map((r) => r[which]).reduce((n, x) => n + x, 0)
  const mode = 'tarnfield.observation.v2'
  function render(input, example = false) {
    const { rows, reviews, asOf, excluded, goals: g } = pilotTools.inspect(input)
    const files = (n, label = 'file') => n + ' ' + label + (n === 1 ? '' : 's')
    const later = g.later.total
      ? `${g.later.sameDay} of ${files(g.later.total)} cleared after intake got an answer on the evidence date.`
      : 'No files cleared after intake.'
    const a = g.arrival
    const labels = reviews.map((r) => ({ id: r.id, basis: r.basis, target: 'unrated' }))
    const when = serviceDate(asOf)
    const requests = rows.filter((r) => r.clock.request !== null).length
    const declines = rows.filter(
      (r) => r.clock.currentFit === 'guide' && r.clock.outcome === 'decline',
    ).length
    const manual = rows.filter((r) => r.clock.cohort === 'unknown').length
    const ids = new Map(rows.map((r) => [r.id, example ? r.name : r.id]))
    $('service-source').textContent = example
      ? 'Eight applications, two days of decisions'
      : 'Your intake · ' + files(rows.length, 'submission')
    $('service-limit').textContent =
      (example
        ? 'Worked example only. Real workflow checks with invented times.'
        : 'Local desk export. ' +
          files(excluded, 'practice file') +
          ' excluded from the observed files. Check outbox receipts against the audit. ') +
      ' As of ' +
      when +
      ' Eastern.'
    $('show-shift').hidden = example
    $('service-stats').innerHTML =
      metrics([
        [a.total ? count(a.sameDay, a.total) : '—', 'Same day · complete at intake'],
        [a.late + a.overdue, 'Late or overdue'],
        [a.due, 'Due today'],
        [percent(g.share), 'Underwriter time within guide'],
      ]) +
      `
    <div class="two">
      <div class="stack"><div><h3>What reached the broker?</h3>
      <p>A quote-intent or decline message needs separate human approval. ${files(requests)} had information requests. Requests, internal decisions and referrals cannot satisfy the same-day goal.</p></div>
      <div>${a.total ? bar('Complete arrivals answered the same day', a.sameDay, a.total) : 'No complete arrivals in this run.'}</div></div>
      <div class="stack"><div><h3>What work did underwriters do?</h3>
      <p>${time(g.time.guide)} within guide, ${time(g.time.exception)} on exceptions, ${time(g.time.manual)} on manual checks and ${time(g.time.unknown)} unclassified. The amount alone cannot make a case an exception.</p></div>
      <div>${g.all ? `<div class="bar-head"><span>Time within guide</span><b>${time(g.time.guide)} / ${time(g.all)}</b></div><div class="track"><i style="width:${g.share * 100}%"></i></div>` : 'No underwriter visits in this tab.'}</div></div>
    </div>
    <details class="service-ledger"><summary>Trace each case · ${files(rows.length, 'submission')}</summary>
    ${table(
      [
        'Submission',
        'Arrived ET',
        'First request',
        'First complete evidence',
        'Decision reply',
        'Result',
        'UW time',
      ],
      rows.map((r) => {
        const c = r.clock
        return [
          ids.get(r.id),
          serviceDate(c.received),
          serviceDate(c.request),
          serviceDate(c.start) + (c.cohort === 'later' ? ' · later' : ''),
          serviceDate(c.answer),
          stateName[c.result],
          time(r.writerMs),
        ]
      }),
    )}
    <p>${later} ${g.unresolved} still incomplete. ${manual} missing prior data. ${files(declines, 'in-guide decline')} to review. ${files(a.paused, 'complete arrival')} now paused. Open arrivals remain in the total. The primary clock uses the Eastern calendar date of receipt, including weekends.</p>
    <p>Assistant time · ${time(matchRows(rows, 'assistantMs'))}. This single observation cannot measure improvement.</p>
    </details>
    <details id="review-lead"><summary>Check whether the team actually wanted these risks</summary>
      <div class="stack">
      <p>Before viewing a recommendation, have an independent reviewer assess each version from its original evidence. Record those judgments here. Each row combines time on the same evidence. Unrated work stays in the denominator.</p>
      <div id="target-stats" aria-live="polite"></div>
      <div class="table"><table><thead><tr><th>File</th><th>Revisions</th><th>Independent judgment</th><th>Time</th><th>Guide</th></tr></thead><tbody>${reviews
        .map(
          (r, i) => `<tr>
        <td>${esc(ids.get(r.id))}</td><td>${esc(r.revisions.join(', '))}</td>
        <td><select data-target="${i}" aria-label="Review ${esc(r.id)} revisions ${esc(r.revisions.join(', '))}"><option value="unrated">Not rated</option><option value="pursue">Pursue</option><option value="other">Outside target</option></select></td>
        <td>${time(r.ms)}</td><td data-ruling="${i}">Hidden</td></tr>`,
        )
        .join('')}</tbody></table></div>
      <div class="result-actions"><button id="save-target" class="cta">Save review</button><label>Reopen judgments <input style="max-width:100%" type="file" id="reopen-target" accept=".json,application/json"></label></div>
      <p id="review-error" role="alert"></p>
      <p>Ratings stay in this page until you save a copy. Review exceptions even when the team wants the business. The estimate covers time in this tab and cannot establish full team performance.</p>
      </div>
    </details>`
    const score = () => {
      const d = pilotTools.labelTime(reviews, labels)
      const fraction =
        d.lower === null ? '—' : d.unrated ? percent(d.lower) + ' to ' + percent(d.upper) : percent(d.lower)
      $('target-stats').innerHTML =
        `<div class="note"><strong>${fraction} of active time on wanted business</strong><p>${time(d.pursue)} marked pursue · ${time(d.other)} outside target · ${time(d.unrated)} awaiting a judgment. ${time(d.disputed)} rated differently from the guide.</p></div>`
      for (const [i, l] of labels.entries())
        document.querySelector('[data-ruling="' + i + '"]').textContent =
          l.target === 'unrated' ? 'Hidden' : activeName[reviews[i].kind]
    }
    document.querySelectorAll('[data-target]').forEach(
      (s) =>
        (s.onchange = () => {
          labels[Number(s.dataset.target)].target = s.value
          score()
        }),
    )
    const version = 'tarnfield.target-review.v1'
    const save = $('save-target')
    save.disabled = !reviews.length
    save.onclick = () => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify({ format: version, example, asOf, labels }, null, 2)], {
          type: 'application/json',
        }),
      )
      a.download = 'tarnfield-' + (example ? 'example-' : '') + 'review.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1500)
    }
    $('reopen-target').onchange = async (e) => {
      const f = e.target.files[0]
      if (!f) return
      try {
        if (f.size > 5000000) throw Error()
        const prior = JSON.parse(await f.text())
        if (e.target !== $('reopen-target')) return
        if (
          prior.format !== version ||
          prior.asOf !== asOf ||
          prior.example !== example ||
          prior.labels.length !== labels.length
        )
          throw Error()
        pilotTools.labelTime(reviews, prior.labels)
        const map = new Map(prior.labels.map((x) => [x.id + '/' + x.basis, x.target]))
        labels.forEach((label, i) => {
          label.target = map.get(label.id + '/' + label.basis)
          document.querySelector('[data-target="' + i + '"]').value = label.target
        })
        score()
        $('review-error').textContent = ''
      } catch {
        if (e.target === $('reopen-target'))
          $('review-error').textContent = 'Use a review saved from this exact observation.'
      }
    }
    score()
    $('load-error').textContent = ''
  }
  const sample = () => render({ ...D.shift, format: mode }, true)
  let token = 0
  $('show-shift').onclick = () => {
    token++
    $('observations').value = ''
    sample()
  }
  $('observations').onchange = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    const run = ++token
    try {
      if (file.size > 5000000) throw Error()
      const data = JSON.parse(await file.text())
      if (run !== token || e.target !== $('observations')) return
      if (data.format === 'tarnfield.observation.v1') {
        if (
          !Array.isArray(data.rows) ||
          data.rows.length > 1000 ||
          data.rows.some(
            (r) =>
              typeof r.id !== 'string' ||
              ![r.assistantMs, r.writerMs].every((n) => Number.isFinite(n) && n >= 0),
          )
        )
          throw Error()
        $('service-source').textContent = 'Earlier desk · Handling times only'
        $('service-limit').textContent =
          'These files do not distinguish complete arrivals or time by guide fit. No score is available.'
        $('service-stats').innerHTML = table(
          ['File', 'Assistant', 'Underwriting'],
          data.rows.map((r) => [r.id, time(r.assistantMs), time(r.writerMs)]),
        )
        $('show-shift').hidden = false
        $('load-error').textContent = ''
        return
      }
      render(data)
    } catch {
      if (run === token && e.target === $('observations')) {
        $('load-error').textContent =
          'Could not open that file. The current report is unchanged. Choose an intact observation export.'
        e.target.value = ''
      }
    }
  }
  sample()
}
