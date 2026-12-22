// End following, after T3's threadFeedEndFollow.ts: the feed follows new content only while
// the reader is at the end, and re-arms only when they come back to the end itself, so a
// small scroll up to reread stops it. T3's threshold is 0; a few pixels absorb rounding on
// the web and between native frames.
export const END_THRESHOLD = 4;

/** How far from the end the reader must be before the scroll-to-end button appears. */
export const JUMP_BUTTON_DISTANCE = 24;

export function isAtEnd(distanceFromEnd: number): boolean {
  return distanceFromEnd <= END_THRESHOLD;
}
