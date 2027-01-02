import { type Submission, type Role, requireThat } from '../domain/model'
import { hasOpenHold } from '../domain/scope'
import { makePacket, packetKey } from './evidence'
import { readJournal, selections, type Note, type Journal } from './investigate'

export function canKeep(s: Submission, role: Role) {
  return (
    s.owner === role &&
    role !== 'auditor' &&
    ['review', 'underwriting', 'manual', 'referred'].includes(s.stage) &&
    !hasOpenHold(s)
  )
}
export async function createNote(
  s: Submission,
  role: Role,
  savedAt: number,
  journal: Journal,
  ids: string[],
): Promise<Note> {
  requireThat(canKeep(s, role), 'Only the assigned reviewer may link passages to an active file.', 403)
  const steps = await readJournal(s, journal)
  const options = selections(steps)
  const chosen = options.filter((id) => ids.includes(id))
  requireThat(chosen.length > 0 && chosen.length === ids.length, 'Select only evidence from the current run.')
  return { journal, chosen, savedAt, by: role }
}
export async function unchanged(s: Submission, note: Note) {
  const packet = makePacket(s)
  packet.revision = note.journal.revision
  return (await packetKey(packet)) === note.journal.basis
}
export function pinned(s: Submission) {
  const note = s.research
  if (!note) return []
  const material = makePacket(s).passages
  return note.chosen.flatMap((id) => material.filter((p) => p.id === id))
}
