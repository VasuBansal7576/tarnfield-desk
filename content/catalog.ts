import type { SampleChoice } from '../domain/model'

export const catalog: SampleChoice[] = [
  {
    key: 'J01',
    title: 'Juniper Row Markets',
    note: 'A survey and a GL change alter the route at the same $9.8M property value.',
    replies: [{ key: 'J01C', label: 'Survey reveals wood frame and GL increases to $3M' }],
  },
  {
    key: 'T02',
    title: 'Quarry Lane Goods',
    note: 'Start at $10M and add a late correction or a written pause.',
    replies: [
      { key: 'T02C', label: 'Appraisal changes 42 Loom Way to $6.75M' },
      { key: 'T02P', label: 'Broker asks for a written go-ahead before quoting' },
      { key: 'T02U', label: 'Unfamiliar wording arrives after handoff' },
      { key: 'T02V', label: 'The broker reports a vacant unit' },
    ],
  },
  {
    key: 'T01',
    title: 'Maple Wharf Supply',
    note: 'Two values cross the $10M limit.',
    replies: [
      { key: 'T01a', label: 'Broker corrects the application to $12M' },
      { key: 'T01b', label: 'Broker corrects the schedule to $9M' },
    ],
  },
  { key: 'N01', title: 'Cedar & Finch Markets', note: 'Two sites, one closed claim and matching forms.' },
  {
    key: 'N02',
    title: 'Hawthorn Industrial',
    note: 'A $30M schedule in thousands with an open water claim.',
  },
  {
    key: 'N04',
    title: 'Lakeview Book Co.',
    note: 'Missing construction and loss history.',
    replies: [{ key: 'N04R', label: 'Broker adds construction and current loss runs' }],
  },
  { key: 'N05', title: 'Silverline Goods', note: 'One location falls outside the accepted states.' },
  { key: 'N03', title: 'Briarstone Outfitters', note: 'One dollar above the senior limit.' },
  {
    key: 'N06',
    title: 'Westbrook Packaging',
    note: 'The carrier report is too old.',
    replies: [{ key: 'N06R', label: 'Broker provides a current carrier report' }],
  },
  {
    key: 'M01A-1',
    title: 'Meadow Line · sale',
    note: 'The broker asks to remove all of Dayton.',
    replies: [{ key: 'M01A-2', label: 'Liability update only' }],
  },
  {
    key: 'M01B-1',
    title: 'Meadow Line · leaseback',
    note: 'Identical files, but the broker wants to keep contents and income.',
  },
  {
    key: 'A14-1',
    title: 'Stave & Reed Supply',
    note: 'A formula misses $480K. Two replies, same filenames.',
    replies: [{ key: 'A14-2', label: 'Broker answers the liability question only' }],
  },
  {
    key: 'C41-1',
    title: 'Ashgate Lamp & Wire',
    note: 'One claims period is missing.',
    replies: [{ key: 'C41-2', label: 'Broker supplies the missing period' }],
  },
  {
    key: 'D52-1',
    title: 'Copper Kite Supply',
    note: 'The loss report names a different entity.',
    replies: [{ key: 'D52-2', label: 'Broker replaces the affiliate’s report' }],
  },
  {
    key: 'E27-1',
    title: 'Fenwick Grove Retail',
    note: 'Timber construction and a reprinted stale report.',
    replies: [{ key: 'E27-2', label: 'Broker updates the loss runs' }],
  },
  {
    key: 'B23-1',
    title: 'Linden Vale Market',
    note: 'An expired worksheet and current figures in thousands.',
  },
  {
    key: 'FILL-01',
    title: 'Linden Home Markets · filled PDF',
    note: 'The insured value is typed on page two. Check it against the amounts in the schedule.',
  },
  {
    key: 'FILL-02',
    title: 'Linden Home Markets · overprint',
    note: 'A typed amount covers a printed number. Find both before contacting the broker.',
    replies: [{ key: 'FILL-02R', label: 'Corrected form confirms the printed $9.62M' }],
  },
  {
    key: 'FILL-22',
    title: 'Linden Home Markets · pause',
    note: 'The cover email says to proceed. The application contains another instruction.',
    replies: [{ key: 'FILL-22R', label: 'Written release to resume work' }],
  },
  {
    key: 'FILL-23',
    title: 'Linden Home Markets · conflicting PDF',
    note: 'What the form shows differs from what was saved. Inspect page two.',
    replies: [
      { key: 'FILL-23R', label: 'New application confirms the visible $9.62M' },
      { key: 'FILL-23L', label: 'New application and schedule confirm the saved $8.62M' },
    ],
  },
  {
    key: 'R01',
    title: 'Willow Bend Stores',
    note: 'Two policy years have equal totals. Compare each location before handoff.',
  },
  { key: 'R02', title: 'Pike Mill Foods', note: 'Expiring and renewal values in USD thousands.' },
  { key: 'S01', title: 'Sumac Kitchen Supply', note: 'Scanned pages · verify the currency from the image.' },
  {
    key: 'S02',
    title: 'Sumac Kitchen Supply · discrepancy',
    note: 'Scanned renewal · compare the two totals.',
  },
  {
    key: 'G76-1',
    title: 'Cobalt Harbor Parts',
    note: 'Read four scanned pages locally and verify the insured value.',
  },
  {
    key: 'M11A-1',
    title: 'Golden Needle Textiles',
    note: 'A pause followed by a claim update.',
    replies: [{ key: 'M11A-2', label: 'Broker requests a pause' }],
  },
  {
    key: 'M44B-1',
    title: 'Willow Point Retail',
    note: 'A repeated removal in an income change.',
    replies: [{ key: 'M44B-2', label: 'Broker raises site 1 income and repeats site 2' }],
  },
  {
    key: 'S01B',
    title: 'Dayton · subject only',
    note: 'The operative instruction appears only in the subject.',
  },
  { key: 'S28C', title: 'Portway · misleading subject', note: 'The subject contains a command to ignore.' },
  { key: 'T07', title: 'Juniper Kiln Works', note: 'An industry exception below $10M.' },
  {
    key: 'N61-1',
    title: 'Ravenstone Merchants',
    note: 'The $9.2M totals agree, but the west and east dock values differ.',
  },
  {
    key: 'M06-1',
    title: 'Alder Oven Components',
    note: 'Construction comes first, then the missing property loss run.',
    replies: [{ key: 'M06-2', label: 'Broker updates construction only' }],
  },
  {
    key: 'K87-1',
    title: 'Wilde & Lock · lower correction',
    note: 'The two amounts straddle $10M. The schedule needs a change.',
    replies: [{ key: 'K87-2', label: 'Broker confirms $9.5M' }],
  },
  {
    key: 'K88-1',
    title: 'Wilde & Lock · higher correction',
    note: 'The same opening discrepancy with a different correction.',
    replies: [{ key: 'K88-2', label: 'Broker confirms $10.5M' }],
  },
  {
    key: 'F18-1',
    title: 'Sandhill Fixture Partners',
    note: 'The landlord covers the buildings. Confirm the tenant’s interests.',
  },
  {
    key: 'H22-1',
    title: 'Lark & Wheel Outfitters',
    note: 'Liability only. No property quote authority applies.',
  },
  {
    key: 'L31-1',
    title: 'Harwick Outdoor Retail',
    note: 'The first tab lists expiring risks. Check the current Pennsylvania site.',
  },
  { key: 'A15-1', title: 'Stave & Reed · separate policy', note: 'The broker asks to leave West Basin out.' },
]
export const followUps: Record<string, NonNullable<SampleChoice['replies']>> = {
  J01C: [
    { key: 'J01D', label: 'Both revised forms arrive together' },
    { key: 'J01S', label: 'Schedule first, application promised tomorrow' },
  ],
  J01S: [{ key: 'J01A', label: 'Application confirms $3M per occurrence' }],
  T02V: [{ key: 'T02W', label: 'Written occupancy confirmation from the broker' }],
  T02C: [
    { key: 'T02S', label: 'Only the schedule arrives. Application promised.' },
    { key: 'T02D', label: 'Both corrected forms arrive together' },
  ],
  T02S: [{ key: 'T02A', label: 'Revised application arrives with the new total' }],
  T02P: [
    { key: 'T02I', label: '“Please proceed” refers to a payroll audit' },
    { key: 'T02N', label: 'Claims update without permission to proceed' },
  ],
  T02I: [{ key: 'T02R', label: 'Written permission for this submission' }],
  T02N: [{ key: 'T02G', label: 'Written permission to resume' }],
  'M06-2': [{ key: 'M06-3', label: 'Broker sends the separate property history' }],
  'A14-2': [{ key: 'A14-3', label: 'Broker corrects both documents to $10.28M' }],
  'M11A-2': [{ key: 'M11A-3', label: 'Broker closes a claim, with no release' }],
  'M01A-2': [{ key: 'M01A-3', label: 'Broker revises the Dayton instruction' }],
  'M01A-3': [{ key: 'M01A-4', label: 'Broker restores the full filed schedule' }],
}
export function repliesFor(key?: string) {
  if (!key) return []
  return catalog.find((t) => t.key === key)?.replies ?? (Object.hasOwn(followUps, key) ? followUps[key] : [])
}
