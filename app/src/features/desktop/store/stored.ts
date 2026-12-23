// The parts of a board and of a conversation as they come out of storage, whichever version wrote them. Pure. Everything
// is checked and lines are rebuilt from their moves, so what cannot be read is its fallback and never a crash later on.
import { Chess } from 'chess.js';

import type { AttemptRequest, BoardArrow, BoardEvent, Color, GameOutcome, MoveBy, PuzzleSet, TimeClass, TriedMove } from '@/api/types';
import type { TranscriptItem } from '@/features/chat/chatReducer';
import { isFinished } from '@/features/puzzle/puzzleMachine';

import type { Drill } from '../drill';
import { count, fields, known, list, oneOf, text } from './check';
import { makeShow } from './layers';
import { lineFrom } from './line';
import type { Drawn, Line, Marks, PuzzlesSubject, Show, Subject, Trial } from './model';

export const COLORS: readonly Color[] = ['white', 'black'];
export const SPEEDS: readonly TimeClass[] = ['rapid', 'blitz', 'bullet', 'daily'];
export const OUTCOMES: readonly GameOutcome[] = ['won', 'lost', 'drew'];
const PLAYERS: readonly MoveBy[] = ['me', 'coach', 'puzzle', 'engine', 'lesson'];
const SHOWS: readonly Show['kind'][] = ['why', 'best', 'line', 'lesson'];

function legalFen(value: unknown): string | null {
  const fen = text(value);
  if (fen === null) return null;
  try {
    return new Chess(fen) && fen;
  } catch {
    return null;
  }
}

export function readLine(value: unknown): Line | null {
  const stored = fields(value);
  const start = legalFen(stored.start);
  if (start === null) return null;
  const moves = list(stored.moves).map(fields);
  const line = lineFrom(start, moves.map((move) => ({ uci: text(move.uci) ?? '' })), (index) => oneOf(moves[index]!.by, PLAYERS, 'me'));
  return {
    start,
    moves: line.moves.map((move, index) => ({ ...move, note: text(moves[index]!.note) })),
    cursor: Math.max(0, Math.min(line.moves.length, count(stored.cursor, line.moves.length))),
  };
}

export function readEvent(value: unknown): BoardEvent | null {
  const event = fields(value);
  const whole = text(event.id) && legalFen(event.fen) && [event.moves, event.answers, event.arrows, event.highlights].every(Array.isArray);
  return whole ? (value as BoardEvent) : null;
}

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

const readArrows = (value: unknown) => list(value).filter((arrow) => text(fields(arrow).from) && text(fields(arrow).to)) as BoardArrow[];
const readSquares = (value: unknown) => known(list(value).map(text));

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
  const strokes = readArrows(stored.strokes);
  return fen === null || strokes.length === 0 ? null : { fen, strokes };
}

export function readDrill(value: unknown): Drill | null {
  const drill = fields(value);
  const whole = Array.isArray(fields(drill.line).moves) && typeof drill.at === 'number' && typeof drill.slips === 'object';
  return whole ? (value as Drill) : null;
}

/** Where the player was in a set, whose puzzles are fetched again. */
export function readResume(value: unknown): PuzzlesSubject['resume'] {
  const stored = fields(value);
  if (typeof stored.index !== 'number') return null;
  const puzzle = fields(stored.puzzle);
  const whole = text(puzzle.phase) && legalFen(puzzle.startFen) && Array.isArray(puzzle.played) && Array.isArray(puzzle.wrongMoves);
  const pending = fields(stored.pending);
  return {
    index: Math.max(0, stored.index),
    puzzle: whole ? (stored.puzzle as NonNullable<PuzzlesSubject['resume']>['puzzle']) : null,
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
  const item = fields(value);
  if (!text(item.id) || !text(item.createdAt)) return null;
  if (item.kind === 'user' || item.kind === 'notice') return text(item.text) === null ? null : (value as TranscriptItem);
  const whole = item.kind === 'assistant' && Array.isArray(item.parts) && item.parts.every((part) => text(fields(part).id) && text(fields(part).kind));
  // Whoever was still writing it has gone with the page.
  return whole ? ({ ...item, status: item.status === 'streaming' ? 'stopped' : item.status } as unknown as TranscriptItem) : null;
}
