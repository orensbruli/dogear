// The item `step` places from `cursor`, wrapping around. With no cursor in the
// list, a forward step gives the first item and a backward one the last.
export const neighbour = <T extends { requestId: string }>(
  ordered: readonly T[],
  cursor: string | undefined,
  step: 1 | -1,
): T | undefined => {
  const at = ordered.findIndex(item => item.requestId === cursor)
  const from = at < 0 && step < 0 ? 0 : at

  return ordered[(from + step + ordered.length) % ordered.length]
}
