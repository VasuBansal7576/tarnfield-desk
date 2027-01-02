/** Offline scoring only. Historical proposals never enter the workflow. */
import archive from '../tests/fixtures/astra.json'
import { explanations, project, validResult } from '../server/language'
import { sha, type Reading, type Submission } from '../domain/model'

export async function historicalReading(s: Submission): Promise<Reading> {
  const key = await sha(s.messages.map((m) => m.contentHash ?? m.hash).join(','))
  const stored = (archive as Record<string, { mode: string; result: unknown }>)[key]
  if (!stored) throw new Error('Missing isolated study reading')
  const sites = s.files.findLast((f) => f.sheet && !s.retired.includes(f.id))?.sheet?.sites ?? []
  const input = await project(s.messages, sites, stored.mode !== 'body')
  const result = validResult(input, stored.result)
  return {
    intent: result.status,
    edits: result.edits,
    lines: result.lines,
    method: 'astra-cache',
    explanation: explanations[result.status],
    version: 'GPT-6.3 Astra · recorded ' + (stored.mode === 'body' ? 'body reading' : 'subject + body'),
  }
}
