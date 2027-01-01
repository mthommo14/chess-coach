// The parts of a board and of a conversation as they come out of storage, whichever version wrote them. Pure. Everything
// is checked and lines are rebuilt from their moves, so what cannot be read is its fallback and never a crash later on.
import { SQUARES, type Square } from 'chess.js';

import { isBoardEvent } from '@/api/shapes';
import type { ArrowTone, AttemptRequest, BoardArrow, BoardEvent, Color, GameOutcome, MoveBy, PuzzleSet, TriedMove } from '@/api/types';
import type { TranscriptItem } from '@/features/chat/chatReducer';
import { readItem as readSaid } from '@/features/chat/readItem';
import { isFinished, type PlayedMove } from '@/features/puzzle/puzzleMachine';
import { count, fields, known, list, oneOf, text, type Fields } from '@/lib/check';

import { positionIn } from '../board/play/setup';
import type { Drill } from '../drill';
import { makeShow } from './layers';
import { lineFrom } from './line';
import type { Drawn, Line, Marks, PuzzlesSubject, Show, Stroke, Subject, Trial } from './model';

export const COLORS: readonly Color[] = ['white', 'black'];
export const OUTCOMES: readonly GameOutcome[] = ['won', 'lost', 'drew'];
/** Each begins with another letter, and `shortLine` writes no more than that. */
const PLAYERS: readonly MoveBy[] = ['me', 'coach', 'puzzle', 'engine', 'lesson'];
/** Lines whose moves are worked out already: more than the games that one thread on the server has room for. */
const WORKED_OUT = 500;
const SHOWS: readonly Show['kind'][] = ['why', 'best', 'line', 'lesson'];
const TONES: readonly ArrowTone[] = ['good', 'bad', 'neutral'];

const legalFen = (value: unknown): string | null => positionIn(text(value) ?? '');

/** A line in a few characters: its moves in one text, who played each of them in another, and the notes by the place of their move. */
export interface ShortLine {
  readonly start: string;
  readonly moves: string;
  readonly by: string;
  readonly notes?: Readonly<Record<string, string>>;
  readonly cursor: number;
}

/** The names of the moves and the positions after them follow from the rest, and `readLine` works them out. */
export function shortLine({ start, moves, cursor }: Line): ShortLine {
  const notes = Object.fromEntries(moves.flatMap(({ note }, at) => (note === null ? [] : [[String(at), note]])));
  return { start, moves: moves.map(({ uci }) => uci).join(' '), by: moves.map(({ by }) => by[0]).join(''), ...(Object.keys(notes).length > 0 ? { notes } : {}), cursor };
}

/** What is written down of each move, one by one or as `shortLine` has them. */
function readPlayed({ moves, by, notes }: Fields): readonly Pick<PlayedMove, 'uci' | 'by' | 'note'>[] {
  if (typeof moves !== 'string') return list(moves).map(fields).map((move) => ({ uci: text(move.uci) ?? '', by: oneOf(move.by, PLAYERS, 'me'), note: text(move.note) }));
  const [letters, noted] = [text(by) ?? '', fields(notes)];
  return moves.split(' ').filter(Boolean).map((uci, at) => ({ uci, by: PLAYERS.find((one) => one[0] === letters[at]) ?? 'me', note: text(noted[String(at)]) }));
}

const workedOut = new Map<string, Line['moves']>();

/** To play a game through takes some milliseconds, and a thread is read whole with every change in it, so it is done once. */
function playThrough(start: string, ucis: readonly string[]): Line['moves'] {
  const key = JSON.stringify([start, ...ucis]);
  const moves = workedOut.get(key) ?? lineFrom(start, ucis.map((uci) => ({ uci })), 'me').moves;
  workedOut.delete(key);
  workedOut.set(key, moves);
  if (workedOut.size > WORKED_OUT) workedOut.delete(workedOut.keys().next().value!);
  return moves;
}

export function readLine(value: unknown): Line | null {
  const stored = fields(value);
  const start = legalFen(stored.start);
  if (start === null) return null;
  const played = readPlayed(stored);
  const moves = playThrough(start, played.map(({ uci }) => uci)).map((move, index) => ({ ...move, by: played[index]!.by, note: played[index]!.note }));
  return { start, moves, cursor: Math.max(0, Math.min(moves.length, count(stored.cursor, moves.length))) };
}

export const readEvent = (value: unknown): BoardEvent | null => (isBoardEvent(value) ? value : null);

export function readTrial(value: unknown): Trial | null {
  const stored = fields(value);
  const line = readLine(stored.line);
  if (!line) return null;
  const before = fields(stored.before);
  const judged = fields(stored.judged);
  return {
    line,
    before: text(before.uci) && text(before.fen) && text(before.san) ? (stored.before as Trial['before']) : null,
    retryOf: typeof stored.retryOf === 'number' ? stored.retryOf : null,
    judged: text(judged.uci) && text(judged.label) && text(judged.comment) && Array.isArray(judged.reply_line) ? (stored.judged as TriedMove) : null,
    find: readEvent(stored.find),
    lead: Math.max(0, Math.min(line.moves.length, count(stored.lead))),
  };
}

const readSquare = (value: unknown): Square | null => SQUARES.find((square) => square === value) ?? null;
const readSquares = (value: unknown) => known(list(value).map(readSquare));

const readArrows = (value: unknown): BoardArrow[] =>
  list(value).flatMap((one) => {
    const { from, to, tone } = fields(one);
    const [tail, head] = [readSquare(from), readSquare(to)];
    return tail && head ? [{ from: tail, to: head, tone: oneOf(tone, TONES, 'neutral') }] : [];
  });

/** A demonstration waits at its step. */
export function readShow(value: unknown): Show | null {
  const stored = fields(value);
  const start = legalFen(stored.start);
  if (start === null) return null;
  const steps = list(stored.steps).map(fields).map((step) => ({
    uci: text(step.uci) ?? '',
    san: text(step.san) ?? '',
    says: text(step.says),
    attacks: readSquares(step.attacks),
    cp: typeof step.cp === 'number' ? step.cp : null,
  }));
  const show = makeShow(
    {
      kind: oneOf(stored.kind, SHOWS, 'line'),
      title: text(stored.title) ?? '',
      ask: text(stored.ask),
      start,
      startCp: typeof stored.startCp === 'number' ? stored.startCp : null,
      opening: text(stored.opening),
      arrows: readArrows(stored.arrows),
      highlights: readSquares(stored.highlights),
      until: count(stored.until, steps.length),
      event: text(stored.event),
      steps,
    },
    false,
  );
  return { ...show, at: Math.max(0, Math.min(show.steps.length, count(stored.at))) };
}

export function readMarks(value: unknown): Marks | null {
  const stored = fields(value);
  const fen = text(stored.fen);
  return fen === null ? null : { fen, arrows: readArrows(stored.arrows), squares: readSquares(stored.squares) };
}

export function readDrawn(value: unknown): Drawn | null {
  const stored = fields(value);
  const fen = text(stored.fen);
  const strokes = list(stored.strokes).flatMap((one) => {
    const { go } = fields(one);
    return readArrows([one]).map((stroke): Stroke => (typeof go === 'number' ? { ...stroke, go } : stroke));
  });
  return fen === null || strokes.length === 0 ? null : { fen, strokes, ...(stored.asked === true ? { asked: true } : {}) };
}

export function readDrill(value: unknown): Drill | null {
  const stored = fields(value);
  const { moves } = fields(stored.line);
  if (!Array.isArray(moves) || !moves.every((move) => text(fields(move).uci))) return null;
  return {
    line: stored.line as Drill['line'],
    at: Math.max(0, Math.min(moves.length, count(stored.at))),
    mistakes: count(stored.mistakes),
    tries: count(stored.tries),
    wrong: text(stored.wrong),
    slips: fields(stored.slips) as Drill['slips'],
  };
}

/** What a puzzle does not say that was kept before a good move was enough in one. */
const NO_GOOD_MOVE = { good: false, other: null } as const;

/** Where the player was in a set, whose puzzles are fetched again. */
export function readResume(value: unknown): PuzzlesSubject['resume'] {
  const stored = fields(value);
  if (typeof stored.index !== 'number') return null;
  const puzzle = fields(stored.puzzle);
  const whole = text(puzzle.phase) && legalFen(puzzle.startFen) && Array.isArray(puzzle.played) && Array.isArray(puzzle.wrongMoves);
  const pending = fields(stored.pending);
  return {
    index: Math.max(0, stored.index),
    puzzle: whole ? { ...NO_GOOD_MOVE, ...(stored.puzzle as NonNullable<NonNullable<PuzzlesSubject['resume']>['puzzle']>) } : null,
    pending: text(pending.puzzle_id) && text(pending.result) ? (stored.pending as AttemptRequest) : null,
  };
}

/** The moves on a board. Until its set is here again, a puzzle that was half solved stands where it will start again. */
export function readMoves(value: unknown, subject: Subject): Line | null {
  const line = readLine(value);
  const puzzle = subject.kind === 'puzzles' ? subject.resume?.puzzle : null;
  return line && puzzle && !isFinished(puzzle) ? { ...line, moves: [], cursor: 0 } : line;
}

/** The set as version 1 kept it with the board, with how many of its puzzles have a result. */
export function countsOf(session: unknown): { readonly title: string | null; readonly count: number; readonly done: number } {
  const set = fields(fields(session).set) as Partial<PuzzleSet>;
  const results = fields(fields(fields(session).progress).results);
  return { title: text(set.title), count: list(set.puzzles).length, done: Object.keys(results).length };
}

export function readItem(value: unknown): TranscriptItem | null {
  const item = readSaid(value);
  // Whoever was still writing it has gone with the page.
  return item?.kind === 'assistant' && item.status === 'streaming' ? { ...item, status: 'stopped' } : item;
}
