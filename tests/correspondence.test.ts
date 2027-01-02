import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { authored, pauseEvidence } from '../domain/instructions'
import { restoredFiling, correspondence } from '../server/correspondence'
import { explicitEdits, locationsIn } from '../server/interests'
import { possibleRevaluation } from '../domain/values'
import type { Site } from '../domain/model'
const sentence = (text: string, id = 'M2.1') => ({ id, text })
test('An explicit stop survives scheduling language and a signature, not a copy of an old thread', () => {
  const sent = [
    sentence('Please review as filed.'),
    sentence('Best regards,', 'M2.2'),
    sentence('Jade', 'M2.3'),
    sentence('P.S. Please stand down on this submission.', 'M2.4'),
  ]
  assert.deepEqual(pauseEvidence(sent), ['M2.4'])
  assert.deepEqual(
    pauseEvidence([sentence('Please review.'), sentence('On Jan 1, Jade wrote:', 'M2.2'), ...sent]),
    [],
  )
  assert.deepEqual(
    pauseEvidence([sentence('Our meeting was cancelled.'), sentence('STOP WORK ON THIS FILE', 'M2.S')]),
    ['M2.S'],
  )
  assert.deepEqual(
    pauseEvidence(
      [sentence('Re: Stop work on this file', 'M2.S'), sentence('Resend the forms')],
      [sentence('Stop work on this file', 'M1.S')],
    ),
    [],
  )
  assert.equal(
    correspondence(
      authored([sentence('Meeting rescheduled.'), sentence('Remove the building at Pine Street', 'M2.S')]),
    ).ordinary,
    undefined,
  )
})
test('Reinstating a prior filing cannot override a second change', () => {
  const good = sentence('Use our original schedule.')
  assert.ok(restoredFiling([good]))
  for (const t of [
    'Close this file.',
    'The premises have been sold.',
    'The unit is vacant.',
    'Transfer the income from one site to another.',
    'Unless the inspector disagrees.',
    'Do not quote.',
  ])
    assert.equal(restoredFiling([good, sentence(t, 'M2.2')]), undefined, t)
})
test('Match units at a shared address and identify both sides of an allocation', () => {
  const sites = [
    { site: 'S1', address: '52 Maple Street Unit 2, Akron OH' },
    { site: 'S2', address: '52 Maple Street Unit 3, Akron OH' },
    { site: 'S3', address: '18 Belle Ave, Lima OH' },
  ]
  assert.deepEqual(
    locationsIn('Only Unit 2 at 52 Maple St', sites).map((x) => x.site),
    ['S1'],
  )
  const edits = explicitEdits(
    [sentence('Please transfer contents limits from 52 Maple Street Unit 2 to 18 Belle Ave.')],
    sites,
  )
  assert.deepEqual(
    edits?.edits.map((x) => x.site),
    ['S1', 'S3'],
  )
  assert.equal(
    explicitEdits(
      [sentence('If the bank agrees, transfer limits from 52 Maple Street Unit 3 to 18 Belle Ave.')],
      sites,
    ),
    null,
  )
})
test('An unchanged grand total cannot excuse a per-site update or a new allocation', () => {
  const sites = [
    { address: '101 King Street, Dayton', amount: 6000000 },
    { address: '53 Linden Lane, Dayton', amount: 2000000 },
  ] as Site[]
  assert.equal(possibleRevaluation('Keep both locations at $8,000,000 total.', sites), false)
  for (const text of [
    'Keep both locations at $8,000,000 each.',
    'Keep both locations at $9,000,000 total.',
    'Use $8,000,000 at 53 Linden Lane.',
    'Keep the $8,000,000 total but shift $100,000 from 101 King Street to 53 Linden Lane.',
  ])
    assert.ok(possibleRevaluation(text, sites), text)
})
