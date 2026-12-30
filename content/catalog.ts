import type { SampleChoice } from '../domain/model'

export const catalog: SampleChoice[] = [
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
  { key: 'G76-1', title: 'Cobalt Harbor Parts', note: 'Two scans that need manual verification.' },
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
  { key: 'T02', title: 'Quarry Lane Goods', note: 'Exactly $10M falls within underwriter authority.' },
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
    note: 'Signed amounts straddle $10M. The schedule needs a change.',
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
