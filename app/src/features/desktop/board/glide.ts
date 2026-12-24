// How a change of the board is moved: whose move it is says how long the pieces take, because a hand knows where its
// piece goes and an eye has to see where another's came from. The times themselves are in tokens.css.

/** Dragged there, pressed there, gone to along the moves, or played by somebody else: Stockfish, the coach, a puzzle. */
export type Way = 'drag' | 'press' | 'step' | 'shown';

/** Two steps closer than this are somebody leafing through a game, and then nothing slides. */
const LEAF_MS = 150;
export const isLeafing = (way: Way, apart: number): boolean => way === 'step' && apart < LEAF_MS;

/** A time as a stylesheet has it, "240ms" or ".24s", in milliseconds. */
export function msIn(time: string): number {
  const value = parseFloat(time) || 0;
  return /[\d.]\s*s\s*$/.test(time) ? value * 1000 : value;
}

/** What a time of tokens.css is on `node`. */
export const msOf = (node: Element, name: string): number => msIn(getComputedStyle(node).getPropertyValue(name));

/** An easing of tokens.css, for a movement that begins where a hand let go. */
export const easingOf = (node: Element, name: string): string => getComputedStyle(node).getPropertyValue(name).trim();
