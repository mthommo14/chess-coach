// Whether the talk follows what is new, and where it goes then. It has two states: it follows, or the reader has released
// it. Only something the reader does releases it, and never what arrives. Pure. The page's part is in following.ts.

/** How far from the end, in pixels, still counts as at the end. */
export const AT_END = 60;
/** What was sent stands this far under the top of a talk of which `seen` is in sight. Of a few lines none is given away for it. */
export const fromTop = (seen: number): number => (seen < 160 ? 10 : 24);

export interface Follow {
  readonly on: boolean;
  /** Where the talk stood last, as far as the page knows. A scroll to any other place is the reader's. */
  readonly went: number;
}

/** The page has gone to a place by itself, and follows from there. */
export const wentTo = (top: number): Follow => ({ on: true, went: top });

/** The talk after a scroll to `top`, which leaves `left` pixels to its end. */
export function afterScroll(follow: Follow, top: number, left: number): Follow {
  if (Math.abs(top - follow.went) <= 1) return follow;
  return { on: top > follow.went && left <= AT_END, went: top };
}

/**
 * Where the talk goes by itself while it follows: to its end, but no further than the start of the newest part, so that a
 * long answer is read from its beginning. Who has gone on from there reads at the end, and stays there.
 */
export function goesTo({ top, start, end }: { readonly top: number; readonly start: number; readonly end: number }): number {
  return Math.max(top, top > start + 1 ? end : Math.min(start, end));
}

/** Whether a key takes the reader back up. Home belongs to the moves of the board. */
export const turnsBack = ({ key, shiftKey }: Pick<KeyboardEvent, 'key' | 'shiftKey'>): boolean => key === 'PageUp' || key === 'ArrowUp' || (key === ' ' && shiftKey);
