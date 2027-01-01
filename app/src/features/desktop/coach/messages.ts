// What was said, as the talk shows it: which position each part of an answer is about, what the coach looked at for it,
// and what it is doing while it writes. Pure.
import { Chess } from 'chess.js';

import type { BoardEvent, Color, LessonSummary, Puzzle, PuzzleSetSummary } from '@/api/types';
import type { AssistantItem, AssistantPart, TranscriptItem, UserItem } from '@/features/chat/chatReducer';
import { playUci } from '@/features/puzzle/puzzleMachine';
import { samePlace } from '@/features/puzzle/session';

import { READING } from '../shell/first/told';
import { START_FEN } from '../store/model';
import { lookingAt } from '../store/status';
import type { KnownLine } from './moves';

/** What a piece of the talk is about, for the small picture beside it, and to put it back on the board. */
export type Spot =
  | { readonly kind: 'event'; readonly event: BoardEvent }
  /** A move of the board's own line: a moment of a game, a move of two AIs. */
  | { readonly kind: 'ply'; readonly ply: number; readonly fen: string; readonly flip: boolean };

export type Made = { readonly kind: 'set'; readonly set: PuzzleSetSummary } | { readonly kind: 'lesson'; readonly lesson: LessonSummary };

/** One row: the position it is about, and what is said of it, in order. */
export interface Row {
  readonly id: string;
  readonly spot: Spot | null;
  /** The board came after these words, and stands under them. */
  readonly ends?: boolean;
  readonly parts: readonly (string | Made)[];
}

/** What the app says by itself about what is on the board. It is worked out each time, and not kept. */
export interface Told extends Row {
  /** A side of a game between AIs, over its move. */
  readonly speaker?: { readonly color: Color; readonly name: string; readonly seconds: number | null };
  /** A quiet line under the words. */
  readonly note?: string | null;
  /** The moves it tells of, where the board has gone on to something else: those of a puzzle that is over. */
  readonly line?: KnownLine;
  /** The wrong try it is about: the puzzle, and how many there were with it. What was said after that try stands after it. */
  readonly tried?: { readonly puzzle: string; readonly count: number };
  /** The position it is about, where a game has ended in it or a good move in a puzzle has led there. What was asked about that stands after it. */
  readonly ended?: string;
  /** The set it begins. What led to the set, up to the answer that made it, stands before it. */
  readonly begins?: string;
  /** The board it begins: its first position, and its first move where it came with moves. What was asked before that board came stands before it. */
  readonly board?: { readonly start: string; readonly first: string | null };
}

export type Entry =
  | { readonly kind: 'told'; readonly row: Told }
  | { readonly kind: 'item'; readonly item: TranscriptItem };

export interface Answer {
  /** What it looked at before it answered, in the server's words. */
  readonly looked: readonly string[];
  readonly rows: readonly Row[];
  /** What it is doing now, while nothing is being written. */
  readonly doing: string | null;
}

/**
 * The tools that do something and look nothing up: what they do is in the talk or on the board already.
 * `messages.test.ts` holds them against the server's list.
 */
export const DOES: ReadonlySet<string> = new Set([
  'show_position', 'show_line', 'set_find_move', 'create_puzzle_set', 'build_training_set', 'open_puzzle_set', 'opening_puzzles', 'mistake_puzzles', 'more_like_it',
  'draft_opening_lesson', 'create_opening_lesson', 'start_practice_game', 'play_practice_move', 'teach', 'lesson_step', 'offer_choices',
  'watch_solving', 'set_level', 'get_memory', 'remember', 'update_memory', 'training_plan', 'write_pgn', 'puzzle_clue', 'puzzle_answer', 'keep_looking',
]);

const lookedAt = (parts: readonly AssistantPart[]) =>
  [...new Set(parts.flatMap((part) => (part.kind === 'tool' && part.status === 'ok' && part.summary && !DOES.has(part.name) ? [part.summary] : [])))];

/** What is known of an answer that is not in it. */
interface Asked {
  readonly stopping?: boolean;
  /** What the question was asked about (`contextOf`). */
  readonly about?: string | null;
}

/** Never less than what is true: the question and its board are read first, then come the tools, each with what it found. */
function doingOf({ parts, status }: AssistantItem, { stopping = false, about = null }: Asked): string | null {
  if (status !== 'streaming') return null;
  if (stopping) return 'Stopping';
  const running = parts.findLast((part) => part.kind === 'tool' && part.status === 'running');
  if (running?.kind === 'tool') return running.label;
  // Words of which none is whole yet are not there.
  const last = parts.findLast((part) => part.kind !== 'text' || wholeWords(part.text).trim() !== '');
  if (!last) return lookingAt(about);
  if (last.kind === 'text') return null;
  return last.kind === 'tool' && last.status === 'ok' && last.summary && !DOES.has(last.name) ? last.summary : 'Finding the words';
}

/** What stands beside a board of the coach, and what a row says when the coach put one up without a word. */
export const captionOf = (event: BoardEvent) => event.prompt ?? event.caption;

/** Each board begins a row of its own, with the words that come after it. */
function rowsOf(item: AssistantItem): readonly Row[] {
  const rows: { id: string; spot: Spot | null; parts: (string | Made)[] }[] = [];
  const row = () => {
    if (rows.length === 0) rows.push({ id: item.id, spot: null, parts: [] });
    return rows.at(-1)!;
  };
  for (const part of item.parts) {
    if (part.kind === 'board') rows.push({ id: part.id, spot: { kind: 'event', event: part.event }, parts: [] });
    else if (part.kind === 'puzzle_set') row().parts.push({ kind: 'set', set: part.set });
    else if (part.kind === 'lesson') row().parts.push({ kind: 'lesson', lesson: part.lesson });
    else if (part.kind === 'text') {
      const text = (item.status === 'streaming' && part === item.parts.at(-1) ? wholeWords(part.text) : part.text).trim();
      if (!text) continue;
      const { parts } = row();
      const before = parts.at(-1);
      if (typeof before === 'string') parts[parts.length - 1] = `${before}\n\n${text}`;
      else parts.push(text);
    }
  }
  if (item.status === 'streaming') return rows;
  const done: Row[] = [];
  for (const one of rows) {
    const before = done.at(-1);
    // A board that ends the words before it is the one they are about.
    if (one.spot?.kind !== 'event' || one.parts.length > 0) done.push(one);
    else if (before && before.spot === null) done[done.length - 1] = { ...before, spot: one.spot, ends: true };
    else done.push({ ...one, parts: [captionOf(one.spot.event)] });
  }
  return done;
}

/** An item never changes once it is whole, and in a long talk nothing of it is worked out or drawn a second time. */
const whole = new WeakMap<AssistantItem, Answer>();

export function answerOf(item: AssistantItem, asked: Asked = {}): Answer {
  const known = whole.get(item);
  if (known) return known;
  const answer: Answer = { looked: lookedAt(item.parts), rows: rowsOf(item), doing: doingOf(item, asked) };
  if (item.status !== 'streaming') whole.set(item, answer);
  return answer;
}

/**
 * After which of the rows about the board something stands that was asked, or said without being asked: the move or the
 * puzzle it was about. A puzzle's own row is there only once it is over, so what was said while it was being solved comes
 * before it, and -1 is before the first of them. Null when it does not say.
 */
function placeOf({ board }: UserItem | AssistantItem, told: readonly Told[]): number | null {
  if (!board) return null;
  const { fen, game, puzzle } = board;
  const upTo = (ply: number) => {
    const last = told.findLastIndex((row) => row.spot?.kind === 'ply' && row.spot.ply <= ply);
    // What is said of the whole comes first, and not only what is said of a later move or puzzle.
    return last === -1 && told[0]?.spot?.kind !== 'ply' ? 0 : last;
  };
  if (puzzle) return upTo(puzzle.status === 'solving' ? puzzle.index - 1 : puzzle.index);
  const same = told.findLastIndex((row) => row.spot?.kind === 'ply' && row.spot.fen === fen);
  if (same !== -1) return same;
  return game ? upTo(game.ply) : null;
}

/**
 * The whole talk in order. What the app says about the moves of a game stands in the order of the game, and a question
 * with its answer after the move it was about, so it reads the same after a reload. How it stands now comes last, and what
 * a wrong try runs into, or how a game ended, comes before whatever was said after it. What was said before the board came,
 * or of the puzzles of another set, stays over what is said of it.
 */
export function entriesOf(items: readonly TranscriptItem[], told: readonly Told[], stands: Told | null = null): readonly Entry[] {
  const before: Entry[] = [];
  const after: Entry[][] = told.map(() => []);
  const rest: Entry[] = [];
  const at = (place: number) => (told.length === 0 ? rest : (after[place] ?? before));
  const { begins: set, board } = told[0] ?? {};
  const led = set !== undefined ? ledTo(items, set) : board ? cameAt(items, board) : 0;
  let place = told.length - 1;
  let asked = false;
  const news = new Set<TranscriptItem>();
  for (const item of items.slice(led)) {
    // What nobody asked for and is about no board, such as news of the player's games, stands where the talk has got to.
    if (item.kind === 'notice') {
      news.add(item);
      at(place).push({ kind: 'item', item });
      continue;
    }
    // Only what was found is news: how far the reading is stays where it began, or it would push every puzzle out of sight.
    if (item.id === READING) {
      at(0).push({ kind: 'item', item });
      continue;
    }
    const about = set !== undefined && isOfAnother(item, set) ? -1 : placeOf(item, told);
    const remark = item.kind === 'assistant' && !asked;
    if (remark && about === null) news.add(item);
    // A question about another board, such as the game beside the puzzles, is the newest thing in the talk.
    const elsewhere = item.kind === 'user' && item.board !== null;
    place = about ?? (remark || elsewhere ? told.length - 1 : place);
    asked = item.kind === 'user';
    const here = at(place);
    // A word on a puzzle stays with what was said of it, and the news stands under both.
    const spot = remark && about !== null ? here.findLastIndex((entry) => entry.kind !== 'item' || !news.has(entry.item)) + 1 : here.length;
    here.splice(spot, 0, { kind: 'item', item });
  }
  const said = [...items.slice(0, led).map((item): Entry => ({ kind: 'item', item })), ...before, ...told.flatMap((row, index): Entry[] => [{ kind: 'told', row }, ...after[index]!]), ...rest];
  if (!stands) return said;
  const since = said.findIndex((entry) => entry.kind === 'item' && isAfter(entry.item, stands));
  const now = since === -1 ? said.length : since;
  return [...said.slice(0, now), { kind: 'told', row: stands }, ...said.slice(now)];
}

const HIDDEN = 'The answer is hidden until you solve this puzzle.';

/**
 * While a puzzle is still to be solved, an answer from before about the same position waits: it says what was better. So it is
 * where the player asks about a mistake in their game, and then takes the puzzles from it.
 */
export function untilSolved(items: readonly TranscriptItem[], { id, fen, played }: Puzzle): readonly TranscriptItem[] {
  const after = played && playUci(fen, played.uci)?.fen;
  let same = false;
  let asked = false;
  return items.map((item) => {
    if (item.kind === 'user') {
      asked = true;
      const { board } = item;
      if (board) same = board.puzzle?.puzzle_id !== id && [fen, after].some((one) => one && samePlace(one, board.fen));
      return item;
    }
    const waits = item.kind === 'assistant' && asked && same;
    if (item.kind === 'assistant') asked = false;
    return waits ? { kind: 'notice', id: item.id, text: HIDDEN, createdAt: item.createdAt } : item;
  });
}

/** Whether the set was made or opened in this answer. */
const made = (item: TranscriptItem, set: string): boolean => item.kind === 'assistant' && item.parts.some((part) => part.kind === 'puzzle_set' && part.set.id === set);

/** The set of the puzzle that it was said about. */
const setOf = (item: TranscriptItem): string | null => (item.kind === 'notice' ? null : (item.board?.puzzle?.set_id ?? null));
const isOfAnother = (item: TranscriptItem, set: string): boolean => setOf(item) !== null && setOf(item) !== set;

/** How many of them were there when a set began: up to the answer that made it, and to the last word on another set before the first on this one. */
function ledTo(items: readonly TranscriptItem[], set: string): number {
  const first = items.findIndex((item) => setOf(item) === set);
  const before = first === -1 ? items : items.slice(0, first);
  return Math.max(items.findLastIndex((item) => made(item, set)), before.findLastIndex((item) => isOfAnother(item, set))) + 1;
}

/** Whether the coach has said what is in the set, after it made it, or is still at it. Then nobody has to say it once more. */
export const saysOfSet = (items: readonly TranscriptItem[], set: string): boolean =>
  items.some((item) => {
    if (item.kind !== 'assistant' || !made(item, set)) return false;
    const { parts, status } = item;
    const at = parts.findIndex((part) => part.kind === 'puzzle_set' && part.set.id === set);
    return status === 'streaming' || parts.slice(at + 1).some((part) => part.kind === 'text' && part.text.trim() !== '');
  });

/** Whether the coach has given the reason of a puzzle in its own words. */
export const saysOfPuzzle = (items: readonly TranscriptItem[], explanation: string): boolean =>
  items.some((item) => item.kind === 'assistant' && item.parts.some((part) => part.kind === 'text' && part.text.includes(explanation)));

/** Before which of them a board came: the first question about it, or none yet. Without a question about something else it was there from the start. */
function cameAt(items: readonly TranscriptItem[], { start, first }: NonNullable<Told['board']>): number {
  const about = items.findIndex((item) => item.kind === 'user' && item.board?.start_fen === start && (first === null || item.board.moves[0]?.uci === first));
  const at = about === -1 ? items.length : about;
  return items.slice(0, at).some((item) => item.kind === 'user') ? at : 0;
}

/** Whether it was said once that wrong try had been made, or that game was over. */
function isAfter(item: TranscriptItem, { tried, ended }: Told): boolean {
  const board = item.kind === 'notice' ? null : item.board;
  if (!board) return false;
  if (ended !== undefined) return board.fen === ended;
  return tried !== undefined && board.puzzle?.puzzle_id === tried.puzzle && board.puzzle.wrong_moves.length >= tried.count;
}

// ---------- the position a row is about ----------

/** The moves of an event, as something words can be about. */
export function linesOf(event: BoardEvent): readonly KnownLine[] {
  const line = { start: event.fen, moves: event.moves };
  // What led there and what it plays are one line, so "5.Ng5" and "6.Nxf7" are both found in it.
  return event.lead ? [{ start: event.lead.fen, moves: [...event.lead.moves, ...event.moves] }, line] : [line];
}

/** Where the event leaves the board: with its line played as far as it plays by itself. */
export function endOf(event: BoardEvent): string {
  const moves = event.moves.slice(0, event.point ?? event.moves.length);
  if (moves.length === 0) return event.fen;
  try {
    const chess = new Chess(event.fen);
    for (const { uci } of moves) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4) || undefined });
    return chess.fen();
  } catch {
    return event.fen;
  }
}

/** An unnumbered move in the words is about this position. */
export function whereOf(spot: Spot | null, fen: string | null): { readonly line: KnownLine; readonly length: number } {
  if (spot?.kind !== 'event') return { line: { start: spot?.fen ?? fen ?? START_FEN, moves: [] }, length: 0 };
  const line = linesOf(spot.event)[0]!;
  return { line, length: line.moves.length };
}

// ---------- as it arrives ----------

/**
 * The words up to the last whole one. A move that has only begun would be words first and a button a moment later, and
 * its number belongs to it.
 */
export const wholeWords = (text: string): string => text.replace(/\S+$/, (last) => (/[.,;:!?)\]"'*`\u2026]$/.test(last) && !/\d\.+$/.test(last) ? last : ''));

const MARKS = ['**', '*', '`'] as const;

/** Words that are still arriving, without the signs of a bold word that has only begun. */
export function soFar(text: string): string {
  const cut = text.lastIndexOf('\n\n') + 1;
  let last = text
    .slice(cut)
    .replace(/\[([^\]]*)(?:\]\([^)]*)?$/, '$1')
    .replace(/[*`]+$/, '');
  for (const mark of MARKS) {
    const rest = mark === '*' ? last.replaceAll('**', '') : last;
    // A star before a space begins an item of a list.
    const count = (mark === '*' ? rest.replace(/^\s*\* /gm, '') : rest).split(mark).length - 1;
    if (count % 2 === 1) last = `${last.trimEnd()}${mark}`;
  }
  return text.slice(0, cut) + last;
}
