// Where Up and Down take the pane's focus ring: from row to row, never onto the
// row actions. `focused` is the key of the element holding the ring. Returns the
// key to focus, or undefined to stay put.
export const rowTarget = (
  ids: readonly string[],
  focused: string | undefined,
  direction: 'up' | 'down',
  hasUndo: boolean,
): string | undefined => {
  const stops = [...ids.map(id => `go:${id}`), ...(hasUndo ? ['undo'] : [])]
  // The actions of a row count as that row.
  const current = stops.indexOf(focused?.replace(/^(edit|rm):/, 'go:') ?? '')
  if (current < 0) return direction === 'down' ? stops[0] : stops.at(-1)

  return stops[current + (direction === 'down' ? 1 : -1)]
}
