// A game against Stockfish on a board: whose move it is, Stockfish's answer, taking back, and the coach's moves for the
// player. Pure. Every move made by a machine names the position it was thought out for, so one that comes late is dropped.
import type { Color } from '@/api/types';

import { endingOf, extend, fenAt } from './line';
import { newTab, START_FEN, turnOf, type Tab } from './model';

/** The position the game has reached, whatever the player is looking back at. */
export const playFen = (tab: Tab): string => fenAt({ ...tab.line, cursor: tab.line.moves.length });

export const isPlaying = (tab: Tab): boolean => tab.subject.kind === 'play';

const atEnd = (tab: Tab) => tab.line.cursor === tab.line.moves.length;

export const playEnding = (tab: Tab) => endingOf({ ...tab.line, cursor: tab.line.moves.length });

/** Stockfish has to answer: it is the other side's turn and nothing else is going on over the board. */
export function owesMove(tab: Tab): boolean {
  if (tab.subject.kind !== 'play' || tab.trial || tab.show) return false;
  return turnOf(playFen(tab)) !== tab.side && playEnding(tab) === null;
}

export const hasBegun = (tab: Tab): boolean => tab.line.moves.length > 0 || tab.line.start !== START_FEN;

function add(tab: Tab, uci: string, by: 'me' | 'coach' | 'engine'): Tab {
  const following = atEnd(tab);
  const line = extend({ ...tab.line, cursor: tab.line.moves.length }, uci, by);
  if (!line) return tab;
  return { ...tab, line: following ? line : { ...line, cursor: tab.line.cursor }, note: null, last: null };
}

/** The player's move, when it is their turn at the end of the game. A phone then shows the game, unless there is a chat to go on with. */
export function playMove(tab: Tab, uci: string): Tab {
  if (!atEnd(tab) || turnOf(playFen(tab)) !== tab.side) return tab;
  const next = add(tab, uci, 'me');
  return next === tab ? tab : { ...next, coachUp: tab.coachUp && (tab.chat.items.length > 0 || tab.draft !== '') };
}

/** Stockfish's answer to `fen`. Dropped when the game has moved on, or was taken back, in the meantime. */
export const engineMove = (tab: Tab, fen: string, uci: string): Tab => (owesMove(tab) && playFen(tab) === fen ? add(tab, uci, 'engine') : tab);

/** A move by the coach for the player, thought out for `fen`. The first legal move for a position counts, whoever made it. */
export function coachMove(tab: Tab, fen: string, uci: string): Tab {
  if (!tab.shared || tab.trial || tab.show || tab.subject.kind !== 'play') return tab;
  return playFen(tab) === fen && turnOf(fen) === tab.side ? add(tab, uci, 'coach') : tab;
}

/** Turning it off also drops a move the coach is still working out, since `coachMove` asks again. */
export const share = (tab: Tab, shared: boolean): Tab => (tab.shared === shared ? tab : { ...tab, shared });

/** Whether there is a move on the player's side to take back. */
export const canTakeBack = (tab: Tab): boolean => tab.line.moves.some((move) => move.by !== 'engine');

/** Back to before the player's last move, with Stockfish's answer to it. */
export function takeBack(tab: Tab): Tab {
  const last = tab.line.moves.findLastIndex((move) => move.by !== 'engine');
  if (last === -1) return tab;
  const moves = tab.line.moves.slice(0, last);
  return { ...tab, trial: null, show: null, line: { ...tab.line, moves, cursor: moves.length } };
}

/** The same position again, from the chosen side. */
export function playAs(tab: Tab, side: Color): Tab {
  return { ...tab, side, orientation: side, trial: null, show: null, note: null, line: { ...tab.line, moves: [], cursor: 0 } };
}

export const newGame = (tab: Tab): Tab => ({ ...playAs(tab, tab.side), subject: { kind: 'play', label: null }, line: { start: START_FEN, moves: [], cursor: 0 } });

/** A game against Stockfish from any position, with the side to move as the player. */
export function playFrom(id: string, from: Tab, fen: string, label: string): Tab {
  const side = turnOf(fen);
  return newTab(id, { kind: 'play', label }, {
    line: { start: fen, moves: [], cursor: 0 },
    side,
    orientation: from.orientation,
    opponent: from.opponent,
    lines: from.lines,
    arrows: from.arrows,
  });
}
