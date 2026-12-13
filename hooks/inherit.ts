import type { Mark } from '../types'
import { arrange, sameRow } from './arrange'

type Messages = Parameters<typeof arrange>[1]

// The marks, from any session's list, whose row is among these messages. Where
// two lists mark the same row, the most recent mark wins.
export const inherit = (lists: readonly (readonly Mark[])[], messages: Messages): Mark[] => {
  const rows = messages.flatMap(m => [m.uuid ?? '', ...m.toolUses.map(t => t.tool_use_id)])
  const held = lists
    .flat()
    .filter(mark => rows.some(row => sameRow(mark.requestId, row)))
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))

  return arrange(held, messages)
}
