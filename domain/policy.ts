import { PEOPLE, activeFiles, current, requireThat, TERMINAL, type Submission } from './model'
import { reviewedSheet } from './scope'

/** A projection of the same revision, never a separate unsynchronized write. */
export function policyRecord(s: Submission) {
  const event = s.decisions.at(-1)
  const form = current(s, 'application'),
    schedule = current(s, 'schedule')
  const sheet = reviewedSheet(s)
  requireThat(
    TERMINAL.includes(s.stage) && event?.receipt && s.verification && form?.application && schedule && sheet,
    'Only final decisions have a policy record.',
    409,
  )
  requireThat(
    event.basis === s.verification.basis &&
      event.amount === s.verification.value &&
      event.amount === sheet.total,
    'The decision is not attached to the confirmed figures.',
    409,
  )
  return {
    schema: 'tarnfield.policy-decision.v1',
    simulation: true,
    reference: event.receipt,
    caseId: s.id,
    revision: s.rev,
    namedInsured: s.analysis.insured,
    proposedTerm: form.application.term,
    lines: form.application.lines,
    currency: 'USD',
    totalInsuredValue: event.amount,
    liabilityLimit: form.application.gl,
    liabilityAggregate: form.application.aggregate,
    sources: {
      application: { sha256: form.id, page: form.marks.value.page, text: form.marks.value.text },
      schedule: {
        sha256: schedule.id,
        worksheet: sheet.title,
        formulaOrRange: sheet.totalRef,
        sourceUnits: sheet.factor,
      },
    },
    locations: sheet.sites.map((t) => ({
      site: t.id,
      address: t.address,
      state: t.state,
      construction: t.construction,
      propertyUSD: t.amount,
      sourceCell: t.cell,
      buildingExplicitlyExcluded: !!t.excludedBuilding,
    })),
    scopeReview: s.scopeReview ?? null,
    lossRuns: activeFiles(s)
      .filter((f) => !!f.history)
      .map((f) => ({
        sha256: f.id,
        issued: f.history!.issued,
        lines: f.history!.lines,
        periods: f.history!.spans,
        claims: f.history!.claims,
        incurredUSD: f.history!.incurred,
        status: f.history!.status,
      })),
    reviewedBy: PEOPLE[s.verification.by].name,
    verification: s.verification.basis,
    guide: s.analysis.guide,
    exceptions: s.analysis.exceptions.map((p) => p.detail),
    referralHistory: s.decisions
      .filter((d) => d.action === 'refer' && d.basis === event.basis)
      .map((d) => ({ from: d.by, to: d.to, reason: d.reason, at: new Date(d.time).toISOString() })),
    decision: {
      outcome: event.action,
      by: PEOPLE[event.by].name,
      role: event.by,
      reason: event.reason,
      at: new Date(event.time).toISOString(),
      exceptionApproval: event.exceptionApproval ?? null,
      recommendation: event.guidance,
    },
  }
}
