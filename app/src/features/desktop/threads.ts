// The colours of threads: their names, their order, and which one the next thread gets. Pure. styles/tokens.css has the
// colours themselves, under the same names.

/** In the order they are given out: each as far from those before it as the worst eye allows. */
export const THREAD_COLORS = ['blue', 'walnut', 'teal', 'brick', 'violet', 'olive', 'plum', 'green'] as const;
export type ThreadColor = (typeof THREAD_COLORS)[number];

/** What `data-thread` can be: a thread's colour, or none for a page of the library. */
export type Tint = ThreadColor | 'plain';

export const isThreadColor = (value: unknown): value is ThreadColor => THREAD_COLORS.includes(value as ThreadColor);

/**
 * The first colour that no thread has. With all eight taken, the one that was used longest ago.
 * `used` grows with every visit to a thread.
 */
export function nextColor(threads: readonly { readonly color: ThreadColor; readonly used: number }[]): ThreadColor {
  const lastUsed = (color: ThreadColor) => Math.max(-Infinity, ...threads.filter((one) => one.color === color).map((one) => one.used));
  return THREAD_COLORS.reduce((best, color) => (lastUsed(color) < lastUsed(best) ? color : best));
}
