/**
 * Scrolls the area that a row is in until the row is in sight. The page itself, which scrolls in a very low window, stays
 * where it is: the row goes along with the board, and who looks at the board is not taken away from it.
 */
export function showInArea(row: Element | null | undefined, block: 'nearest' | 'start' | 'center') {
  if (!row) return;
  const page = document.scrollingElement;
  const top = page?.scrollTop;
  row.scrollIntoView({ block });
  if (page && top !== undefined && page.scrollTop !== top) page.scrollTop = top;
}
