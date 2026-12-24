// What a hand has moved on the table: which sheets lie there, on which side, how wide, and which is over the other. It is
// kept in this browser, and written down when a pull is over and never in the middle of one.
import { useSyncExternalStore } from 'react';

import { fields, oneOf } from '@/lib/check';

import { LIST, SCORE, TALK, UNMOVED, type Moved, type SheetName, type SideOf } from '../../geometry';

export const KEY = 'chess-coach.table.v1';

const SIDES: readonly SideOf[] = ['l', 'r'];
const SHEETS: readonly SheetName[] = ['talk', 'score', 'list'];

/** Reads what was kept field by field: one bad field falls back alone. */
export function parseMoved(value: unknown): Moved {
  const stored = fields(value);
  const [talk, score, list] = [fields(stored.talk), fields(stored.score), fields(stored.list)];
  const yes = (what: unknown, otherwise: boolean) => (typeof what === 'boolean' ? what : otherwise);
  const size = (what: unknown, { least, most }: { readonly least: number; readonly most: number }) => (typeof what === 'number' && what >= least && what <= most ? Math.round(what) : null);
  return {
    talk: { open: yes(talk.open, UNMOVED.talk.open), side: oneOf(talk.side, SIDES, UNMOVED.talk.side), w: size(talk.w, TALK) },
    score: { open: yes(score.open, UNMOVED.score.open), side: oneOf(score.side, SIDES, UNMOVED.score.side), w: size(score.w, SCORE), h: size(score.h, { least: SCORE.low, most: 4000 }) },
    list: { open: typeof list.open === 'boolean' ? list.open : null, w: size(list.w, LIST) },
    first: oneOf(stored.first, ['talk', 'score'], UNMOVED.first),
    newest: oneOf(stored.newest, SHEETS, UNMOVED.newest),
  };
}

let current: Moved | null = null;
const listeners = new Set<() => void>();

function read(): Moved {
  if (current) return current;
  try {
    current = parseMoved(JSON.parse(window.localStorage.getItem(KEY) ?? 'null'));
  } catch {
    current = UNMOVED;
  }
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A sheet that is opened is the newest, and one that is put away is not. */
export function withSheet(moved: Moved, name: SheetName, open: boolean): Moved {
  const next = { ...moved, [name]: { ...moved[name], open } };
  if (open) return { ...next, newest: name };
  return moved.newest === name ? { ...next, newest: name === 'talk' ? 'score' : 'talk' } : next;
}

export const kept = {
  get: read,
  set(next: Moved) {
    if (next === read()) return;
    current = next;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Full or blocked: it holds until the page closes.
    }
    for (const listener of listeners) listener();
  },
};

/** How the things lie, as far as a hand has moved them. */
export const useKept = (): Moved => useSyncExternalStore(subscribe, read, () => UNMOVED);
