import { readFileSync, writeFileSync } from 'node:fs'
import { makeMail, unpack } from '../server/mail'
import type { Message } from '../domain/model'
for (const [key, parent, body, hour] of [
  [
    'T02U',
    'T02',
    'Please review the application. Our service desk uses violet folders for January renewals. The color is for our internal tracking.',
    11,
  ],
  [
    'T02V',
    'T02',
    'Please review the submission. One detail from the survey is missing. The front unit at 42 Loom Way is vacant after the tenant moved out.',
    11,
  ],
  [
    'T02W',
    'T02V',
    'The owner confirms that the front unit at 42 Loom Way is vacant. Wholesale trade continues in the rear unit. The property schedule and insured values are correct as filed.',
    13,
  ],
] as const) {
  const last = await unpack(readFileSync('public/samples/' + parent + '.eml'))
  const m = makeMail(
    body + '\n\nLeah Reed',
    'Re: ' + last.subject!.replace(/^Re: /, ''),
    '',
    [],
    { id: last.messageId, sender: 'leah@northquay.example' } as Message,
    'nq-' + key.toLowerCase(),
    Date.parse('2026-12-30T' + (hour + 5) + ':10Z'),
  )
  writeFileSync(
    'public/samples/' + key + '.eml',
    Buffer.from(m)
      .toString()
      .replace(/^From: .+$/m, 'From: Leah Reed <leah@northquay.example>'),
  )
}
