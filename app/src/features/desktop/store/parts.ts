// A thread that has gone on in two places since both had the same: in two windows of a browser (`withOwn` in persist.ts)
// or on two devices (carry.ts). Each board and each other thing of it is a part. What only one place has changed is as it
// is there, so only what both have changed needs a word about who counts. Pure.
import type { Parts, Thread } from './model';

/** A thread as it is written down. */
interface Written {
  readonly boards: readonly { readonly id: string }[];
  readonly [thing: string]: unknown;
}

/** What a thread has besides its boards and its conversation. */
export type Thing = 'name' | 'color' | 'active' | 'pair' | 'acted' | 'unshared' | 'asked' | 'draft' | 'choices' | 'watch' | 'unread' | 'used' | 'hangs';
export type Place = 'mine' | 'theirs';

/** Two texts that differ have the same sum about once in nine thousand million million times (cyrb53). */
export function sum(value: unknown): string {
  const text = JSON.stringify(value) ?? '';
  let [high, low] = [0xdeadbeef, 0x41c6ce57];
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}

const boardPart = (id: string) => `board ${id}`;

/** What stands for a thread afterwards: a sum of every board, and of each of `things`. */
export const partsOf = (written: Written, things: readonly string[]): Parts =>
  Object.fromEntries([...things.map((thing) => [thing, sum(written[thing])]), ...written.boards.map((board) => [boardPart(board.id), sum(board)])]);

/** Whether both have changed a part since `was`, and not to the same. */
export const isTorn = (was: Parts, mine: Parts, theirs: Parts, part: string): boolean => mine[part] !== theirs[part] && mine[part] !== was[part] && theirs[part] !== was[part];

/**
 * Where a part is taken from. What both have changed is as in the place that is `newer`, but a board that one has closed
 * and the other has gone on with stays.
 */
export function whoseOf(was: Parts, mine: Parts, theirs: Parts, newer: Place): (part: string) => Place {
  return (part) => {
    if (!isTorn(was, mine, theirs, part)) return mine[part] === theirs[part] || theirs[part] === was[part] ? 'mine' : 'theirs';
    if (mine[part] === undefined || theirs[part] === undefined) return mine[part] === undefined ? 'theirs' : 'mine';
    return newer;
  };
}

/** Whether anything that is taken from `mine` is not in `theirs` yet. */
export const isLeft = (mine: Parts, theirs: Parts, whose: (part: string) => Place): boolean =>
  [...new Set([...Object.keys(mine), ...Object.keys(theirs)])].some((part) => mine[part] !== theirs[part] && whose(part) === 'mine');

/** `theirs`, with each board and each of `things` from the place it is taken from. */
export function joined(mine: Thread, theirs: Thread, things: readonly Thing[], whose: (part: string) => Place): Thread {
  const own = Object.fromEntries(things.flatMap((thing) => (whose(thing) === 'mine' ? [[thing, mine[thing]]] : [])));
  const ids = new Set([...theirs.boards, ...mine.boards].map((board) => board.id));
  const boards = [...ids].flatMap((id) => (whose(boardPart(id)) === 'mine' ? mine : theirs).boards.find((board) => board.id === id) ?? []);
  const next: Thread = { ...theirs, ...own, boards: boards.length > 0 ? boards : mine.boards };
  return next.boards.some((board) => board.id === next.active) ? next : { ...next, active: next.boards[0]!.id };
}
