import type { Mark } from '../types'

type Message = {
  uuid?: string
  toolUses: readonly { tool_use_id: string }[]
}

// A row drawn for one block of a message has the message's uuid with the last
// group replaced by the block number: 11111111-2222-3333-4444-000000000000.
const BLOCK = /-0{9}\d{3}$/

export const sameRow = (a: string, b: string): boolean =>
  a === b || (BLOCK.test(a) !== BLOCK.test(b) && a.slice(0, 24) === b.slice(0, 24))

// One mark per row, in conversation order. A row that is no longer in the
// messages (compacted away) counts as older than all of them.
export const arrange = (marks: readonly Mark[], messages: readonly Message[]): Mark[] => {
  const position = ({ requestId }: Mark) =>
    messages.findIndex(
      m => sameRow(requestId, m.uuid ?? '') || m.toolUses.some(t => t.tool_use_id === requestId),
    )
  const unique = marks.filter(
    (mark, i) => marks.findIndex(other => sameRow(other.requestId, mark.requestId)) === i,
  )

  return unique.sort((a, b) => position(a) - position(b))
}
