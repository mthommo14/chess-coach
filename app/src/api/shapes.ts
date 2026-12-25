// Checks for what comes from the server in a chat, and out of storage again: the events of an answer, and the board that
// went with a question. The server can be newer than this page, and what is kept can be older, so nothing is taken for
// what its type says before it was looked at. Where the app only compares a word, one it does not know fits too.
import { validateFen } from 'chess.js';

import type {
  AcceptableMove,
  ApiChoices,
  AppPlace,
  ArrowTone,
  BoardAnswer,
  BoardArrow,
  BoardEvent,
  BoardEventKind,
  BoardGame,
  BoardMove,
  BoardPuzzle,
  BoardState,
  ChatEvent,
  ChatEventName,
  Color,
  LessonSummary,
  LineMove,
  Move,
  Picture,
  PlayStart,
  PuzzleSetSummary,
  WalkPlace,
} from './types';

export type Check = (value: unknown) => boolean;

export const isText: Check = (value) => typeof value === 'string';
export const isNumber: Check = (value) => typeof value === 'number';
export const isFlag: Check = (value) => typeof value === 'boolean';
export const isFen = (value: unknown): value is string => typeof value === 'string' && validateFen(value).ok;
export const isOneOf = <T extends string>(...words: readonly T[]): Check => (value) => words.includes(value as T);
/** Null, or left out by whoever does not know it yet. */
export const isMaybe = (is: Check): Check => (value) => value === null || value === undefined || is(value);
const isListOf = (is: Check): Check => (value) => Array.isArray(value) && value.every(is);
/** An object with these fields. Naming a type asks for a check of every field it has. */
export const isWith = <T = Record<string, unknown>>(checks: Readonly<Record<keyof T, Check>>): Check => {
  const all = Object.entries<Check>(checks);
  return (value) => typeof value === 'object' && value !== null && all.every(([name, is]) => is((value as Readonly<Record<string, unknown>>)[name]));
};

const isColor = isOneOf<Color>('white', 'black');
const MOVE = { uci: isText, san: isText };
const isLine = isListOf(isWith<LineMove>({ ...MOVE, note: isMaybe(isText) }));
const isPicture = isWith<Picture>({ fen: isFen, orientation: isColor, last_move: isMaybe(isWith<Move>(MOVE)) });
const isAppPlace = isOneOf<AppPlace>('play', 'games', 'puzzles', 'lessons', 'ai', 'encyclopedia', 'progress', 'you', 'new_game', 'game_for_two', 'set_up');

const isSet = isWith<PuzzleSetSummary>({
  id: isText,
  title: isText,
  rationale: isText,
  created_at: isText,
  count: isNumber,
  mine: isMaybe(isNumber),
  attempted: isNumber,
  solved_first_try: isNumber,
  good: isMaybe(isNumber),
  first_fen: isMaybe(isFen),
  orientation: isMaybe(isColor),
  endless: isMaybe(isFlag),
});

const isLesson = isWith<LessonSummary>({
  id: isText,
  title: isText,
  opening: isWith<LessonSummary['opening']>({ name: isText, eco: isText }),
  side: isColor,
  line_count: isNumber,
  drilled_lines: isNumber,
  puzzle_set_id: isMaybe(isText),
  created_at: isText,
  board: isMaybe(isPicture),
});

const isBoard = isWith<BoardEvent>({
  id: isText,
  kind: isOneOf<BoardEventKind>('position', 'line', 'find_move'),
  fen: isFen,
  orientation: isColor,
  caption: isText,
  arrows: isListOf(isWith<BoardArrow>({ from: isText, to: isText, tone: isOneOf<ArrowTone>('good', 'bad', 'neutral') })),
  highlights: isListOf(isText),
  moves: isLine,
  prompt: isMaybe(isText),
  answers: isListOf(isWith<AcceptableMove>({ ...MOVE, win: isNumber })),
  answer_kind: isMaybe(isText),
  point: isMaybe(isNumber),
  place: isMaybe(isText),
  lead: isMaybe(isWith({ fen: isFen, moves: isLine })),
  walk: isMaybe(isWith<WalkPlace>({ id: isText, title: isText, how: isText, part: isText, part_name: isText, step: isNumber, steps: isNumber, status: isText })),
});
export const isBoardEvent = (value: unknown): value is BoardEvent => isBoard(value);

const EVENTS: Readonly<Record<ChatEventName, Check>> = {
  // An older server gives its answers no number.
  session: isWith({ session_id: isText, turn: isMaybe(isNumber) }),
  text_delta: isWith({ text: isText }),
  tool_start: isWith({ id: isText, name: isText, label: isText }),
  tool_end: isWith({ id: isText, ok: isFlag, summary: isText }),
  puzzle_set: isWith({ set: isSet }),
  lesson: isWith({ lesson: isLesson }),
  board: isBoard,
  choices: isWith<ApiChoices>({ prompt: isMaybe(isText), options: isListOf(isWith<ApiChoices['options'][number]>({ label: isText, message: isText, open: isMaybe(isAppPlace) })) }),
  play: isWith<PlayStart>({
    id: isText,
    title: isText,
    fen: isFen,
    color: isColor,
    level: isNumber,
    goal: isMaybe(isOneOf('win', 'draw', 'queen')),
    place: isText,
    clock: isMaybe(isWith({ minutes: isNumber, seconds: isNumber })),
  }),
  watch: isWith({ on: isFlag }),
  level: isWith({ level: isWith({}) }),
  error: isWith({ code: isText, message: isText }),
  done: () => true,
};
const CHECKS: ReadonlyMap<string, Check> = new Map(Object.entries(EVENTS));

export const isEventName = (name: string): boolean => CHECKS.has(name);
/** Whether this is an event that the app knows, with all that belongs to it. */
export const isChatEvent = (value: { readonly event: string; readonly data: unknown }): value is ChatEvent => CHECKS.get(value.event)?.(value.data) ?? false;

const isTried = isWith({ ...MOVE, fen: isText });
const isWrongMoves = isListOf(isTried);
const isState = isWith<BoardState>({
  mode: isText,
  event_id: isMaybe(isText),
  puzzle: isMaybe(
    isWith<BoardPuzzle>({ set_id: isMaybe(isText), puzzle_id: isMaybe(isText), index: isNumber, status: isText, wrong_moves: isWrongMoves, hints: isNumber, revealed: isFlag, good_move: isMaybe(isTried), said: isMaybe(isListOf(isText)) }),
  ),
  game: isMaybe(isWith<BoardGame>({ game_id: isText, ply: isNumber })),
  // These only go to the server again, with the question they belong to.
  lesson: isMaybe(isWith({})),
  walk: isMaybe(isWith({})),
  drawn: isMaybe(isWith({})),
  orientation: isColor,
  start_fen: isFen,
  moves: isListOf(isWith<BoardMove>({ ...MOVE, by: isText })),
  fen: isFen,
  answer: isMaybe(isWith<BoardAnswer>({ ...MOVE, event_id: isText })),
});
export const isBoardState = (value: unknown): value is BoardState => isState(value);
