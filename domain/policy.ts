import { PEOPLE, activeFiles, current, requireThat, TERMINAL, type Submission } from './model'
import { renewalMatches } from './renewal'
import { reviewedSheet } from './scope'

/** Only assistant-verified, reconciled figures reach the simulated entry fields. */
export function policyFields(s: Submission) {
  const form = current(s, 'application'),
    schedule = current(s, 'schedule')
  const sheet = reviewedSheet(s)
  requireThat(
    s.verification &&
      form?.application &&
      schedule &&
      sheet &&
      !s.analysis.problems.length &&
      s.verification.value === sheet.total &&
      renewalMatches(sheet, s.verification.renewalCheck) &&
      form.application.value === sheet.total,
    'A current verified handoff is required.',
    409,
  )
  return {
    simulation: true,
    caseId: s.id,
    revision: s.notification ? s.rev - 1 : s.rev,
    namedInsured: s.analysis.insured,
    proposedTerm: form.application.term,
    lines: form.application.lines,
    currency: 'USD',
    totalInsuredValue: s.verification.value,
    industry: form.application.industry,
    salesUSD: form.application.sales,
    liabilityLimit: form.application.gl,
    liabilityAggregate: form.application.aggregate,
    sources: {
      application: {
        sha256: form.id,
        page: form.marks.value.page,
        text: form.marks.value.text,
        ...(form.marks.value.typedLabel
          ? {
              fieldLabel: form.marks.value.typedLabel,
              evidence: 'Stored form value and appearance text agree',
            }
          : {}),
      },
      schedule: {
        sha256: schedule.id,
        worksheet: sheet.title,
        ...(schedule.scan ? { page: schedule.marks[sheet.totalRef].page, kind: 'checked scan' } : {}),
        formulaOrRange: sheet.totalRef,
        sourceUnits: sheet.factor,
        ...(sheet.renewal
          ? {
              period: sheet.renewal.proposed,
              priorPeriod: sheet.renewal.prior,
              checkedLocation: s.verification.renewalCheck,
            }
          : {}),
      },
    },
    locations: sheet.sites.map((t) => ({
      site: t.id,
      address: t.address,
      state: t.state,
      construction: t.construction,
      propertyUSD: t.amount,
      sourceCell: t.cell,
      stateCell: t.stateCell,
      constructionCell: t.buildCell,
      breakdown: t.fields ?? null,
      buildingExplicitlyExcluded: !!t.excludedBuilding,
    })),
    ...(activeFiles(s).some((f) => f.scan)
      ? {
          scanReview: {
            pages: activeFiles(s)
              .filter((f) => f.scan)
              .map((f) => ({
                sha256: f.id,
                pages: f.pages,
                reader: PEOPLE[f.scan!.by].name,
                at: new Date(f.scan!.time).toISOString(),
                engine: f.scan!.engine,
              })),
            independentChecks: s.decisions
              .filter((d) => d.basis === s.verification!.basis && d.scanCheck)
              .map((d) => ({
                value: d.scanCheck,
                by: PEOPLE[d.by].name,
                at: new Date(d.time).toISOString(),
              })),
          },
        }
      : {}),
    scopeReview: s.scopeReview ?? null,
    ...(s.specialist?.length ? { specialistFindings: s.specialist } : {}),
    ...(s.release ? { writtenRelease: s.release } : {}),
    ...(s.readingFlags?.length ? { reviewerFlags: s.readingFlags } : {}),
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
    ...(s.verification.brief ? { decisionBrief: s.verification.brief } : {}),
    reviewedBy: PEOPLE[s.verification.by].name,
    verification: s.verification.basis,
    guide: s.analysis.guide,
    exceptions: s.analysis.exceptions.map((p) => p.detail),
    referralHistory: s.decisions
      .filter((d) => d.action === 'refer' && d.basis === s.verification!.basis)
      .map((d) => ({
        from: d.by,
        to: d.to,
        reason: d.reason,
        at: new Date(d.time).toISOString(),
        ...(d.cited ? { cited: d.cited } : {}),
      })),
  }
}
export function hasPolicyRecord(s: Submission) {
  return TERMINAL.includes(s.stage) && !!s.verification && !!s.decisions.at(-1)?.receipt
}

export function policyRecord(s: Submission) {
  const event = s.decisions.at(-1)
  requireThat(
    hasPolicyRecord(s) && event?.receipt && s.verification,
    'Only current final decisions have a policy record.',
    409,
  )
  requireThat(
    event.basis === s.verification.basis && event.amount === s.verification.value,
    'The decision is not attached to the confirmed figures.',
    409,
  )
  return {
    schema: 'tarnfield.policy-decision.v1',
    reference: event.receipt,
    ...policyFields(s),
    decision: {
      outcome: event.action,
      by: PEOPLE[event.by].name,
      role: event.by,
      reason: event.reason,
      ...(event.cited ? { cited: event.cited } : {}),
      at: new Date(event.time).toISOString(),
      exceptionApproval: event.exceptionApproval ?? null,
      recommendation: event.guidance,
    },
  }
}
