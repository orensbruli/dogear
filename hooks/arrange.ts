import type { Mark } from '../types'

type Message = {
  uuid?: string
  toolUses: readonly { tool_use_id: string }[]
}

// One mark per row, in conversation order. A row that is no longer in the
// messages (compacted away) counts as older than all of them.
export const arrange = (marks: readonly Mark[], messages: readonly Message[]): Mark[] => {
  const position = ({ requestId }: Mark) =>
    messages.findIndex(
      m => m.uuid === requestId || m.toolUses.some(t => t.tool_use_id === requestId),
    )
  const unique = marks.filter(
    (mark, i) => marks.findIndex(other => other.requestId === mark.requestId) === i,
  )

  return unique.sort((a, b) => position(a) - position(b))
}
