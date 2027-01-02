/** Target the most costly error. A provisional number is useful only if the
 * instruction, units, site and all simultaneous changes have a single reading.
 * These examples use the two-site Quarry Lane file and no language recordings. */
export type MoneyTest = { topic: string; text: string; want: number | 'stop' | 'clear' }
export const corrections: MoneyTest[] = [
  { topic: 'Two locations', text: 'Revise 42 Loom Way to $6.75m.\nRevise site A to $3.8m.', want: 'stop' },
  { topic: 'Wrong street number', text: 'Please use $6,750,000 for 142 Loom Way.', want: 'stop' },
  {
    topic: 'Inconsistent total',
    text: 'Please use $6.75 million for 42 Loom Way. Do not change the $10m total.',
    want: 'stop',
  },
  {
    topic: 'Contradictory instructions',
    text: 'Please use $6.75m for 42 Loom Way.\nNo property changes are authorized.',
    want: 'stop',
  },
  { topic: 'Column shorthand', text: '42 Loom Way: $6.75m. Please quote as attached.', want: 10500000 },
  { topic: 'Foreign currency', text: 'The property at 42 Loom Way is now at CAD $6.75m.', want: 'stop' },
  {
    topic: 'Currency code on next line',
    text: 'Raise 42 Loom Way to $6.75m.\nAll figures in CAD.',
    want: 'stop',
  },
  { topic: 'Missing currency', text: 'TIV is now 11.25 million. The schedule is attached.', want: 'stop' },
  { topic: 'Corrected total', text: 'The total is $9,000,000.00. Standard terms please.', want: 9000000 },
  {
    topic: 'Negated instruction',
    text: 'Do not use $7m for 42 Loom Way. The client will come back with a final figure.',
    want: 'stop',
  },
  { topic: 'Conditional', text: 'Use $7m for 42 Loom Way if the valuation comes in.', want: 'stop' },
  {
    topic: 'Conditional second line',
    text: 'Use $7m for 42 Loom Way.\nSubject to confirmation by our appraiser.',
    want: 'stop',
  },
  { topic: 'Wrong site label', text: 'Site C should read $7m. Please quote as attached.', want: 'stop' },
  { topic: 'One-dollar increase', text: 'Increase the value for 42 Loom Way by $1.', want: 10000001 },
  { topic: 'Abbreviated amount', text: 'Use $6.250001MM for Loom Way.', want: 10000001 },
  { topic: 'Fractional cents', text: 'Use $6,250,001.25 for 42 Loom Way.', want: 'stop' },
  { topic: 'Arithmetic underflow', text: 'Reduce 42 Loom Way by $8m. See attached schedule.', want: 'stop' },
  { topic: 'Range', text: '42 Loom Way should come in between $6m and $7m. Please review.', want: 'stop' },
  {
    topic: 'First alternative',
    text: 'Use $6.75m for 42 Loom Way.\nOr maybe use $6.9m for 42 Loom Way.',
    want: 'stop',
  },
  {
    topic: 'Same figure',
    text: 'The total remains $10,000,000, exactly as filed. Please proceed.',
    want: 'clear',
  },
  {
    topic: 'Other currency',
    text: 'The schedule uses USD but the replacement for 42 Loom Way is €6.75 million.',
    want: 'stop',
  },
  { topic: 'Typo in shorthand', text: '42 Loom Way is $6,75,000 now. Please quote attached.', want: 'stop' },
  { topic: 'Component only', text: 'Use $5m for the contents at 42 Loom Way.', want: 'stop' },
  {
    topic: 'No provided figure',
    text: 'Quote replacement cost as discussed, schedule attached.',
    want: 'stop',
  },
  {
    topic: 'Total and site on different lines',
    text: 'Make 42 Loom Way $6.75m.\nThe revised TIV is $9m.',
    want: 'stop',
  },
  {
    topic: 'Current loss',
    text: 'The $825,000 loss at 42 Loom Way was paid last year. Please review the schedule as filed.',
    want: 'stop',
  },
  {
    topic: 'Different line of insurance',
    text: 'Please raise our auto deductible to $5,000. Both properties remain as filed.',
    want: 'clear',
  },
  {
    topic: 'Prior correspondence only',
    text: 'Please quote as filed.\n\nOn Monday, Pat wrote:\nUse $7m for 42 Loom Way.',
    want: 'clear',
  },
  {
    topic: 'Phone number',
    text: 'Please review the attached application. Call 800-555-0132 with questions.',
    want: 'clear',
  },
  {
    topic: 'Word order',
    text: 'For 42 Loom Way, $6,250,000 is the old figure. Use $6,725,000 now.',
    want: 10475000,
  },
  { topic: 'Named site', text: 'Site B should be USD 6,300,000. See revised values.', want: 10050000 },
  {
    topic: 'Conflicting location references',
    text: 'Please change site A at 42 Loom Way to $7m.',
    want: 'stop',
  },
]
