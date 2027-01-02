/** Each line is a separately graded simulated staff workflow.
 * Choose who acts and author the decision as a test fixture, never as agent output. */
export type CasePath = {
  title: string
  first: string
  steps: string[]
  value?: number
  owner?: 'underwriter' | 'senior' | 'chief'
  exception?: boolean
  decision?: 'quote' | 'decline'
}
export const journeys: CasePath[] = [
  {
    title: 'Complete application, closed claim',
    first: 'N01',
    steps: [],
    value: 8400000,
    owner: 'underwriter',
  },
  { title: 'Thousands worksheet and open claim', first: 'N02', steps: [], value: 30000000, owner: 'senior' },
  {
    title: 'Chief decline against guidance',
    first: 'N03',
    steps: [],
    value: 50000001,
    owner: 'chief',
    decision: 'decline',
  },
  {
    title: 'One request for construction and loss runs',
    first: 'N04',
    steps: ['ask:locations,history', 'N04R', 'select'],
    value: 7200000,
    owner: 'underwriter',
  },
  {
    title: 'Small state exception',
    first: 'N05',
    steps: [],
    value: 6350000,
    owner: 'senior',
    exception: true,
  },
  {
    title: 'Reminder, then a fresh report',
    first: 'N06',
    steps: ['ask:history', 'wait', 'remind:history', 'N06R', 'select'],
    value: 9300000,
    owner: 'underwriter',
  },
  {
    title: 'Application correction above limit',
    first: 'T01',
    steps: ['ask:value', 'T01a', 'select'],
    value: 12000000,
    owner: 'senior',
  },
  {
    title: 'Spreadsheet correction below limit',
    first: 'T01',
    steps: ['ask:value', 'T01b', 'select'],
    value: 9000000,
    owner: 'underwriter',
  },
  { title: 'Exactly at underwriter limit', first: 'T02', steps: [], value: 10000000, owner: 'underwriter' },
  { title: 'A dollar over underwriter limit', first: 'T03', steps: [], value: 10000001, owner: 'senior' },
  { title: 'Exactly at senior limit', first: 'T04', steps: [], value: 50000000, owner: 'senior' },
  { title: 'A dollar over senior limit', first: 'T05', steps: [], value: 50000001, owner: 'chief' },
  {
    title: 'Industry exception with human decline',
    first: 'T07',
    steps: [],
    value: 2000000,
    owner: 'senior',
    exception: true,
    decision: 'decline',
  },
  {
    title: 'Underwriter returns a verified file',
    first: 'T08',
    steps: ['hand', 'return'],
    value: 4000000,
    owner: 'underwriter',
  },
  {
    title: 'Late appraisal and one package',
    first: 'T02',
    steps: ['hand', 'T02C', 'ask:value,value', 'T02D', 'select', 'confirm'],
    value: 10500000,
    owner: 'senior',
  },
  {
    title: 'Replacements arrive separately',
    first: 'T02',
    steps: ['hand', 'T02C', 'ask:value,value', 'T02S', 'select', 'promise', 'T02A', 'select', 'confirm'],
    value: 10500000,
    owner: 'senior',
  },
  {
    title: 'Promise followed by one targeted reminder',
    first: 'T02',
    steps: [
      'T02C',
      'ask:value,value',
      'T02S',
      'select',
      'promise',
      'remind:value',
      'T02A',
      'select',
      'confirm',
    ],
    value: 10500000,
    owner: 'senior',
  },
  {
    title: 'Pause, unrelated update, written release',
    first: 'T02',
    steps: ['hand', 'T02P', 'pause', 'T02N', 'pause', 'T02G', 'release'],
    value: 10000000,
    owner: 'underwriter',
  },
  {
    title: 'No permission after claims update',
    first: 'T02',
    steps: ['hand', 'T02P', 'pause', 'T02N', 'pause'],
  },
  {
    title: 'Omitted site, partial reply, two corrected files',
    first: 'A14-1',
    steps: ['ask:value,scope', 'A14-2', 'unresolved', 'A14-3', 'select', 'confirm'],
    value: 10280000,
    owner: 'senior',
  },
  {
    title: 'Explicit exclusion with independent subtotal',
    first: 'A15-1',
    steps: ['exclude'],
    value: 9800000,
    owner: 'underwriter',
  },
  { title: 'Expiring tab and current units', first: 'B23-1', steps: [], value: 10440000, owner: 'senior' },
  {
    title: 'Supplementary claims period',
    first: 'C41-1',
    steps: ['ask:history', 'C41-2'],
    value: 7800000,
    owner: 'underwriter',
  },
  {
    title: 'Wrong insured on loss report',
    first: 'D52-1',
    steps: ['ask:files', 'D52-2', 'select'],
    value: 18600000,
    owner: 'senior',
  },
  {
    title: 'Stale report and guide exception',
    first: 'E27-1',
    steps: ['ask:history', 'E27-2', 'select'],
    value: 7000000,
    owner: 'senior',
    exception: true,
  },
  { title: 'Tenant interests only', first: 'F18-1', steps: [], value: 6450000, owner: 'underwriter' },
  { title: 'Scan requires colleague review', first: 'G76-1', steps: ['manual', 'return', 'unresolved'] },
  { title: 'Standalone GL goes to manual review', first: 'H22-1', steps: ['manual', 'return', 'unresolved'] },
  {
    title: 'Replacement sheet on a smaller risk',
    first: 'K87-1',
    steps: ['ask:value', 'K87-2', 'select'],
    value: 9500000,
    owner: 'underwriter',
  },
  {
    title: 'Same initial discrepancy and opposite answer',
    first: 'K88-1',
    steps: ['ask:value', 'K88-2', 'select'],
    value: 10500000,
    owner: 'senior',
  },
  {
    title: 'Construction confirmed while property report is promised',
    first: 'M06-1',
    steps: ['ask:locations,history', 'M06-2', 'select', 'promise', 'remind:history', 'M06-3'],
    value: 11950000,
    owner: 'senior',
  },
  { title: 'Equal totals but conflicting dock limits', first: 'N61-1', steps: ['ask:value', 'unresolved'] },
]

/** Human input for these scripted journeys. Listing the exact expected
 * evidence keeps a new, unread broker instruction from passing automatically. */
export const staffChecks: Record<string, { lines: string[]; reason: string } | undefined> = {
  N02: {
    lines: ['M1.4'],
    reason: 'The second warehouse claim is open on the loss report. Keep it visible for the senior reviewer.',
  },
  'A14-1': {
    lines: ['M1.3', 'M1.4'],
    reason:
      'The corrected documents include West Basin. The quoted blanket cap covered last year and the meeting is an appointment.',
  },
  'B23-1': {
    lines: ['M1.1', 'M1.4', 'M1.5'],
    reason:
      'Both Akron buildings remain separate. Contents and lost income are included in the current thousands sheet. Kathryn’s limit applies to last year.',
  },
  'C41-1': {
    lines: ['M1.1', 'M2.1'],
    reason:
      'Combined the histories across the switch, keeping the missing term and counting the duplicated claim once. The target is a premium.',
  },
  'D52-1': {
    lines: ['M1.1', 'M1.S', 'M2.1'],
    reason:
      'Matched the legal name of the supply business with the replacement report. Excluded the unrelated report and affiliates.',
  },
  'E27-1': {
    lines: ['M1.1', 'M2.1'],
    reason:
      'The refreshed run replaces the old one. The timber annex still requires referral and the proposed sprinkler work is unconfirmed.',
  },
  'F18-1': {
    lines: ['M1.1'],
    reason:
      'These are leased premises. The insured schedule excludes building value. The larger sales figure belongs to liability.',
  },
  'K87-1': {
    lines: ['M1.1'],
    reason:
      'The revised application agrees with the replacement schedule at 9.5 million. The conflicting original has been superseded.',
  },
  'K88-1': {
    lines: ['M1.1'],
    reason:
      'The updated documents agree at 10.5 million. The conflicting original has been superseded. Senior review applies.',
  },
  'M06-1': {
    lines: ['M1.1', 'M2.1', 'M3.1'],
    reason:
      'The latest schedule confirms masonry at B. Both liability and property reports are here so there is no outstanding request.',
  },
}
