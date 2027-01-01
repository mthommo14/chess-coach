// A position while it is being put together on the big board: what stands on it, the piece that is ready to be put down or
// was picked up, and how it was before each change. The rules are pure; the board (SetBoard.tsx) and the leaf beside it
// (library/play/SetUp.tsx) draw the one that is held here.
import { useSyncExternalStore } from 'react';

import type { PieceCode } from '@/features/board/pieceSvgs';

import { pieceName } from '../pieces';
import { EMPTY, fenOf, put, setupFrom, shift, type Setup } from './setup';

/** What a press on a square does: puts this piece there, or takes away what is there. Null picks it up. */
export type Tool = PieceCode | 'none' | null;

export interface Setting {
  readonly setup: Setup;
  readonly tool: Tool;
  /** The square of the piece that goes to the next one that is pressed. */
  readonly picked: string | null;
  /** The piece that is being dragged. It comes from a square, or from a tray. */
  readonly drag: { readonly code: PieceCode; readonly from: string | null; readonly finger: boolean } | null;
  /** The square it is over. */
  readonly over: string | null;
  readonly past: readonly Setup[];
  /** What has just happened, for who does not see it. */
  readonly says: string;
}

const MOST_PAST = 100;
const NOTHING: Omit<Setting, 'setup'> = { tool: null, picked: null, drag: null, over: null, past: [], says: '' };

export const settingFrom = (setup: Setup): Setting => ({ ...NOTHING, setup });

/** Another position, with the one before to go back to. */
export const changed = (now: Setting, setup: Setup, says = ''): Setting =>
  setup === now.setup ? { ...now, picked: null, says } : { ...now, setup, says, picked: null, past: [...now.past.slice(1 - MOST_PAST), now.setup] };

/** Whose squares are otherwise: "e4 is empty". A whole board that comes back is not read out square by square. */
function backTo(before: Setup, { pieces }: Setup): string {
  const squares = [...new Set([...Object.keys(before.pieces), ...Object.keys(pieces)])].filter((square) => before.pieces[square] !== pieces[square]);
  if (squares.length === 0 || squares.length > 2) return 'Taken back';
  return `Taken back: ${squares.map((square) => (before.pieces[square] ? `${pieceName(before.pieces[square])} on ${square}` : `${square} is empty`)).join(', ')}`;
}

export function undone(now: Setting): Setting {
  const before = now.past.at(-1);
  if (!before) return now;
  const says = backTo(before, now.setup);
  // The same words a second time are read again.
  return { ...now, setup: before, past: now.past.slice(0, -1), picked: null, says: says === now.says ? `${says}\u00a0` : says };
}

export const putOn = (now: Setting, square: string, code: PieceCode | null): Setting =>
  code || now.setup.pieces[square] ? changed(now, put(now.setup, square, code), code ? `${pieceName(code)} on ${square}` : `${square} is empty`) : now;

/**
 * A piece by its letter: a white one, and with the same letter again a black one in its place, as if the white one had never
 * come. So a king that it took from another square is there again.
 */
export function typed(now: Setting, square: string, kind: 'K' | 'Q' | 'R' | 'B' | 'N' | 'P'): Setting {
  const there = now.setup.pieces[square];
  const before = undone(now);
  const again = there?.[1] === kind && fenOf(put(before.setup, square, there)) === fenOf(now.setup);
  return putOn(again ? before : now, square, there === `w${kind}` ? `b${kind}` : `w${kind}`);
}

export function moved(now: Setting, from: string, to: string | null): Setting {
  const code = now.setup.pieces[from];
  return code ? changed(now, shift(now.setup, from, to), to ? `${pieceName(code)} on ${to}` : `${from} is empty`) : now;
}

/** A press on a square, by hand or with Enter. The same piece on it once more takes it away. */
export function pressed(now: Setting, square: string): Setting {
  const { tool, picked, setup } = now;
  const there = setup.pieces[square];
  if (tool) return putOn(now, square, tool === 'none' || there === tool ? null : tool);
  if (picked) return picked === square ? { ...now, picked: null } : moved(now, picked, square);
  return there ? { ...now, picked: square, says: `${pieceName(there)} picked up` } : now;
}

/** A piece of a tray that is ready for the squares that are pressed, until it is pressed again. */
export const ready = (now: Setting, tool: Exclude<Tool, null>): Setting => ({ ...now, tool: now.tool === tool ? null : tool, picked: null });

// ---------- the one on the board ----------

let current: Setting = settingFrom(EMPTY);
/** What the page was opened for: a position to look at, or one to play from. */
let goal: 'board' | 'game' = 'board';
const listeners = new Set<() => void>();

export function setSetting(how: (now: Setting) => Setting) {
  const next = how(current);
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

/** Most positions that somebody wants are nearly the one they are looking at, and an empty board is one press away. */
export function beginSetting(fen: string, what: typeof goal) {
  goal = what;
  setSetting(() => settingFrom(setupFrom(fen)));
}
export const settingGoal = () => goal;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const read = () => current;
export const useSetting = (): Setting => useSyncExternalStore(subscribe, read, read);
