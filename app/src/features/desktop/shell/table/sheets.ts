// Putting a sheet away and bringing it back, by a button or a key. Only on a table: a phone has no room for sheets of its own.
import { flushSync } from 'react-dom';

import type { Moved, SheetName } from '../../geometry';
import { toBoard } from '../Skips';
import { kept, withSheet } from './kept';
import { toggled } from './moving';
import { atOnce } from './pace';
import { table } from './things';

/** The key of each, as docs/desktop-ux.md has them. */
export const SHEET_KEY = { talk: 'T', score: 'M', list: 'Ctrl B' } as const satisfies Record<SheetName, string>;

const sheet = (name: SheetName) => document.querySelector<HTMLElement>(`[data-sheet="${name}"]`);
const tongue = (name: SheetName) => document.querySelector<HTMLElement>(`[data-tongue="${name}"]`);

/** Whoever was in it with the keyboard goes on at what brings it back, and the other way round. */
function set(name: SheetName, open: boolean, next = withSheet(kept.get(), name, open)) {
  const at = document.activeElement;
  const along = open ? at === tongue(name) : (sheet(name)?.contains(at) ?? false);
  flushSync(() => kept.set(next));
  // The list has no tongue: the menu brings it back, and its key.
  if (along) (open ? sheet(name)?.querySelector<HTMLElement>('.put-away') : (tongue(name) ?? toBoard()))?.focus({ preventScroll: true });
}

export const putAway = (name: SheetName) => set(name, false);
/** `as` is how a hand has laid it, and without that it lies as it did. */
export const bringBack = (name: SheetName, as?: Moved) => set(name, true, as);

/** On a page of the library only the list lies there. */
const isThere = (name: SheetName) => {
  const plan = table.plan();
  return plan !== null && plan.hold === 'table' && (name === 'list' || plan.things.leaf === null);
};

/** One that is in sight goes, and any other comes. */
export function toggleSheet(name: SheetName) {
  if (isThere(name)) set(name, toggled(name, table.plan()!, kept.get()).open);
}

/** How the two lay before the board was alone. */
let before = { talk: true, score: true };

/** The talk and the scoresheet go, so that only the board is left, and come back as they were. */
export function toggleBoth() {
  if (!isThere('talk')) return;
  const moved = kept.get();
  const [talk, score] = [moved.talk.open, moved.score.open];
  const alone = !talk && !score;
  if (!alone) before = { talk, score };
  const next = alone ? before : { talk: false, score: false };
  kept.set({ ...moved, talk: { ...moved.talk, open: next.talk }, score: { ...moved.score, open: next.score } });
}

/** The same with a key: what is done with a key is there at once. */
export const byKey = (what: () => void) => () => {
  atOnce();
  what();
};
