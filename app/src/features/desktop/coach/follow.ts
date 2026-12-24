// Whether the talk goes along with what is new. Pure.

/** How far from its end, in pixels, the talk still counts as read to the end. */
export const NEAR_END = 140;

export interface Follow {
  /** Whether it goes along with what is new. */
  readonly along: boolean;
  /** Where it went by itself, and null once the reader has scrolled: any other place was chosen by the reader. */
  readonly went: number | null;
}

/** The page has gone to a place by itself, and goes along from there. */
export const wentTo = (top: number): Follow => ({ along: true, went: top });

/**
 * The talk after a scroll to `top`, which leaves `left` pixels to its end. A scroll of the page's own changes nothing. The
 * reader's stops it, and starts it again once they are back near the end.
 */
export function afterScroll(follow: Follow, top: number, left: number): Follow {
  if (follow.went !== null && Math.abs(top - follow.went) <= 1) return follow;
  return { along: left < NEAR_END, went: null };
}
