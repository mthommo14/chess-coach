// The boards the player has open, each in a tab of its own. This is everything the workspace keeps; the views draw it
// and nothing else holds board state. A board is a base line (a game, a puzzle, a lesson, a game against Stockfish)
// with at most one layer over it: a trial or a demonstration. Leaving a layer drops it, so what was under it is
// always exactly as it was.
import type { BoardArrow, BoardEvent, Color, GameOutcome, TimeClass, TriedMove } from '@/api/types';
import { INITIAL_CHAT_STATE, type ChatState } from '@/features/chat/chatReducer';
import type { PlayedMove } from '@/features/puzzle/puzzleMachine';
import type { PuzzleSession } from '@/features/puzzle/session';

import type { Drill } from '../drill';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Moves from a position, and how many of them are on the board. */
export interface Line {
  readonly start: string;
  readonly moves: readonly PlayedMove[];
  readonly cursor: number;
}

export type Subject =
  /** A game against Stockfish, from the start or from a position. `label` names where it came from. */
  | { readonly kind: 'play'; readonly label: string | null }
  | { readonly kind: 'game'; readonly id: string; readonly speed: TimeClass; readonly outcome: GameOutcome; readonly ready: boolean }
  | { readonly kind: 'puzzles'; readonly id: string; readonly session: PuzzleSession | null }
  | { readonly kind: 'lesson'; readonly id: string; readonly name: string | null; readonly branch: string | null; readonly drill: Drill | null };

/** Moves tried out over the board, which count for nothing and are gone when the player goes back. */
export interface Trial {
  readonly line: Line;
  /** The last move before the trial began, still marked until something is tried. */
  readonly before: PlayedMove | null;
  /** The move of a reviewed game that is being tried again. */
  readonly retryOf: number | null;
  /** What the review makes of the first move tried. */
  readonly judged: TriedMove | null;
  /** A move the coach asked for, which the first move answers. */
  readonly find: BoardEvent | null;
}

export interface ShowStep {
  readonly uci: string;
  readonly san: string;
  readonly fen: string;
  /** What the move does, in "you" and "they" terms. */
  readonly says: string | null;
  /** The squares the moved piece now attacks, when that is the point of the move. */
  readonly attacks: readonly string[];
  /** White's evaluation, once it is known. */
  readonly cp: number | null;
}

/** A line played out on the board, one move at a time. */
export interface Show {
  readonly kind: 'why' | 'best' | 'line' | 'lesson';
  /** The move or the idea it is about. */
  readonly title: string;
  /** The question it answers, as the player asked it. */
  readonly ask: string | null;
  readonly start: string;
  readonly startCp: number | null;
  /** What is said before the first move. */
  readonly opening: string | null;
  readonly arrows: readonly BoardArrow[];
  readonly highlights: readonly string[];
  readonly steps: readonly ShowStep[];
  /** How many of the steps are on the board. */
  readonly at: number;
  readonly playing: boolean;
  /** It plays by itself up to here; the rest is there to step through. */
  readonly until: number;
  /** The coach's own event, when it is one. */
  readonly event: string | null;
}

/** What the workspace itself says in the coach's column, until something else happens. */
export interface Note {
  readonly title: string | null;
  readonly text: string | null;
}

export type Pane = 'tool' | 'moves' | 'engine';
export type LibraryView = 'games' | 'puzzles' | 'openings' | 'progress' | 'appearance';

/** A step of Stockfish's strength, or the one measured to be nearest the player's own. */
export type Opponent = 'near' | 1 | 3 | 5 | 8;
export type LineCount = 1 | 2 | 3;

export interface Tab {
  readonly id: string;
  readonly subject: Subject;
  /** What the player called it, over the name it has by itself. */
  readonly name: string | null;
  readonly line: Line;
  /** The player's own colour, whichever way the board is turned. */
  readonly side: Color;
  readonly orientation: Color;
  /** The coach may move the player's pieces as well. */
  readonly shared: boolean;
  readonly trial: Trial | null;
  readonly show: Show | null;
  /** The last demonstration, for Replay. */
  readonly last: Show | null;
  /** The move of the game the player is having another go at. */
  readonly retry: number | null;
  readonly note: Note | null;
  readonly pane: Pane;
  /** On a phone the coach takes the place of the left pane. */
  readonly coachUp: boolean;
  readonly opponent: Opponent;
  readonly lines: LineCount;
  readonly arrows: boolean;
  /** An unsolved puzzle's best line has been asked for. */
  readonly revealed: boolean;
  readonly draft: string;
  readonly chat: ChatState;
  readonly past: readonly ChatState[];
  /** Grows with every visit: the largest is the tab used last. */
  readonly used: number;
}

export interface Workspace {
  readonly tabs: readonly Tab[];
  readonly active: string;
  /** Closed tabs, the last one closed first. */
  readonly closed: readonly { readonly tab: Tab; readonly at: number }[];
  /** What is open over the left pane, over whichever board is active. */
  readonly library: LibraryView | null;
  readonly visits: number;
}

export function newTab(id: string, subject: Subject, set: Partial<Tab> = {}): Tab {
  return {
    id,
    subject,
    name: null,
    line: { start: START_FEN, moves: [], cursor: 0 },
    side: 'white',
    orientation: 'white',
    shared: false,
    trial: null,
    show: null,
    last: null,
    retry: null,
    note: null,
    pane: 'tool',
    coachUp: false,
    opponent: 'near',
    lines: 1,
    arrows: false,
    revealed: false,
    draft: '',
    chat: INITIAL_CHAT_STATE,
    past: [],
    used: 0,
    ...set,
  };
}

export const freePlay = (id: string): Tab => newTab(id, { kind: 'play', label: null }, { coachUp: true });

export function newWorkspace(id: string): Workspace {
  return { tabs: [{ ...freePlay(id), used: 1 }], active: id, closed: [], library: null, visits: 1 };
}

export const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');
export const turnOf = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'black' : 'white');
export const colorName = (color: Color) => (color === 'white' ? 'White' : 'Black');
