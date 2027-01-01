// A lesson on the board, one step at a time. The server has the steps and judges the moves; here is what they do to the
// board. Pure. Steps that follow each other stay one line, so the player can look back over all of it.
import type { BoardEvent, LineMove, Picture, Walk, WalkReply } from '@/api/types';
import { samePlace } from '@/features/puzzle/session';

import { endFen, extend, lineFrom } from './line';
import { newBoard, type Board, type Choices, type Thread, type WalkSubject } from './model';
import { standing } from './standing';
import { pairOf } from './threads';

/**
 * Where a lesson is: its step has yet to arrive, the coach is showing it, it waits because the player stopped it,
 * it asks for a move, the move is being looked at, the move was found, it waits for the player to go on, or it is over.
 */
type WalkPhase = 'loading' | 'showing' | 'paused' | 'asking' | 'looking' | 'answered' | 'waiting' | 'done';

const subjectOf = (board: Board): WalkSubject | null => (board.subject.kind === 'walk' ? board.subject : null);

const set = (board: Board, change: Partial<WalkSubject>, rest: Partial<Board> = {}): Board => ({
  ...board,
  ...rest,
  subject: { ...(board.subject as WalkSubject), ...change },
});

export const walkBoard = (id: string, walk: Pick<Walk, 'id' | 'title'>): Board =>
  newBoard(id, { kind: 'walk', id: walk.id, title: walk.title, walk: null, from: 0, going: false, trying: null, reply: null });

/** A lesson that was just asked for, over the position that the player was looking at. The server has yet to give it an id. */
export const walkToCome = (id: string, title: string, { fen, orientation }: Pick<Picture, 'fen' | 'orientation'>): Board => ({
  ...walkBoard(id, { id: '', title }),
  line: { start: fen, moves: [], cursor: 0 },
  side: orientation,
  orientation,
});
export const isToCome = (board: Board): boolean => subjectOf(board)?.id === '';
/** It has come, and its first step takes the place of that position. */
export const walkCame = (board: Board, { id, title }: Pick<Walk, 'id' | 'title'>): Board => (isToCome(board) ? set(board, { id, title }) : board);

const isFound = (reply: WalkReply | null): boolean => reply?.result === 'right' || reply?.result === 'shown';

/** The lesson under whatever is laid over it. Null when the board has none. */
export function phaseOf(board: Board): WalkPhase | null {
  const subject = subjectOf(board);
  if (!subject) return null;
  const { walk, going, trying, reply } = subject;
  if (!walk) return 'loading';
  if (trying) return 'looking';
  if (board.line.cursor < board.line.moves.length) return going ? 'showing' : 'paused';
  if (walk.status === 'done') return 'done';
  if (walk.status === 'paused') return 'paused';
  // Watching, the words have their time and then the next step comes. What can be pressed waits for the player.
  if (walk.board.kind !== 'find_move') return going && walk.how === 'watch' && walk.choices === null ? 'showing' : 'waiting';
  return isFound(reply) ? 'answered' : 'asking';
}

/** A lesson that the server no longer has waits for nobody. Its moves stay on the board. */
export function withoutWalk(board: Board): Board {
  const subject = subjectOf(board);
  return subject?.walk ? { ...board, subject: { ...subject, walk: null, going: false, trying: null, reply: null } } : board;
}

// ---------- a step ----------

const played = (fen: string, moves: readonly LineMove[]) => {
  const line = lineFrom(fen, moves, 'coach');
  return line.moves.map((move, index) => ({ ...move, note: moves[index]!.note }));
};

function place(board: Board, walk: Walk, plays: boolean): Board {
  const { board: event } = walk;
  const start = event.lead?.fen ?? event.fen;
  const { line } = board;
  const at = [line.start, ...line.moves.map((move) => move.fen)].findLastIndex((fen) => samePlace(fen, start));
  const before = at === -1 ? [] : line.moves.slice(0, at);
  const moves = [...before, ...played(at === -1 ? start : at === 0 ? line.start : before[at - 1]!.fen, event.lead?.moves ?? event.moves)];
  return {
    ...board,
    subject: { ...(board.subject as WalkSubject), title: walk.title, walk, from: before.length, going: plays, trying: null, reply: null },
    line: { start: at === -1 ? start : line.start, moves, cursor: plays ? before.length : moves.length },
    side: walk.side,
    orientation: subjectOf(board)!.walk ? board.orientation : event.orientation,
    trial: null,
    show: null,
    clue: null,
  };
}

/**
 * The lesson as the server has it. A step that is on the board already stays as it is, unless it is to be played again
 * from its beginning.
 */
export function walkStep(board: Board, walk: Walk, { plays, again = false }: { readonly plays: boolean; readonly again?: boolean }): Board {
  const subject = subjectOf(board);
  if (subject?.id !== walk.id) return board;
  const same = subject.walk?.board.id === walk.board.id && !again;
  return same ? set(board, { title: walk.title, walk }) : place(board, walk, plays);
}

/** The lesson whose later chapters the server is still working out, or null. */
export function chaptersToCome(board: Board): string | null {
  const walk = subjectOf(board)?.walk;
  return walk?.parts.some(({ steps }) => steps === null) ? walk.id : null;
}

/** They are known now. The player can have gone on since the server was asked, so nothing else is taken from `told`. */
export function chaptersCame(board: Board, told: Pick<Walk, 'id' | 'parts'>): Board {
  const walk = subjectOf(board)?.walk;
  if (!walk || walk.id !== told.id || chaptersToCome(board) === null || told.parts.some(({ steps }) => steps === null)) return board;
  const isDone = (id: string) => walk.parts.some((part) => part.id === id && part.done);
  return set(board, { walk: { ...walk, parts: told.parts.map((part) => ({ ...part, done: part.done || isDone(part.id) })) } });
}

/** What a step in the chat says of its lesson, until the rest of it has been read. */
export function walkOfEvent(event: BoardEvent, known: Walk | null): Walk | null {
  const at = event.walk;
  if (!at) return null;
  const parts = known?.parts ?? [];
  const here = { id: at.part, name: at.part_name, steps: at.steps, done: false };
  return {
    id: at.id,
    title: at.title,
    opening: known?.opening ?? null,
    note: known?.note ?? null,
    side: event.orientation,
    how: at.how,
    parts: parts.some((part) => part.id === at.part) ? parts : [...parts, here],
    part: at.part,
    step: at.step,
    steps: at.steps,
    status: at.status,
    says: '',
    board: event,
    choices: null,
    updated_at: known?.updated_at ?? '',
  };
}

// ---------- by itself ----------

/** Between two moves of a step, and before its first. */
export const MOVE_MS = 900;
const FIRST_MS = 500;
/** After an answer that was right, in a lesson the player plays or one of the first steps. */
const FOUND_MS = 700;
const LETTER_MS = 60;
const WORDS_LEAST_MS = 2000;
const WORDS_MOST_MS = 9000;

/** How much longer or shorter everything takes at each pace the player can choose. */
export const PACE = { slow: 1.5, normal: 1, fast: 0.6 } as const;

/**
 * A lesson for somebody new, by its note or as a step of the path. What happened after a move is told in two halves
 * there, so the second one comes by itself.
 */
const isFirstSteps = ({ note, opening }: Walk) => note?.startsWith('first-steps/') || (note === null && opening === null);

/** What the lesson does next without a press, and after how long. Null when it waits for the player. */
export function walkGoesOn(board: Board, pace: keyof typeof PACE): { readonly does: 'move' | 'next'; readonly ms: number } | null {
  const subject = subjectOf(board);
  if (!subject?.walk || !subject.going || board.trial || board.show) return null;
  const { walk, from } = subject;
  const { cursor, moves } = board.line;
  const at = (ms: number) => ms * PACE[pace];
  switch (phaseOf(board)) {
    case 'showing':
      if (cursor < moves.length) return { does: 'move', ms: at(cursor === from ? FIRST_MS : MOVE_MS) };
      return { does: 'next', ms: at(Math.min(WORDS_MOST_MS, Math.max(WORDS_LEAST_MS, walk.says.length * LETTER_MS))) };
    case 'answered':
      return walk.how === 'you_play' || isFirstSteps(walk) ? { does: 'next', ms: at(FOUND_MS) } : null;
    default:
      return null;
  }
}

export const walkMove = (board: Board): Board =>
  phaseOf(board) === 'showing' ? { ...board, line: { ...board.line, cursor: board.line.cursor + 1 } } : board;

/** The player lets the coach go on, from the step on the board. */
export const walkGoing = (board: Board): Board => (subjectOf(board)?.walk ? set(board, { going: true }, { trial: null, show: null }) : board);

// ---------- the player's move ----------

/** Puts the move on the board while the server looks at it. */
export function walkTry(board: Board, uci: string): Board {
  if (phaseOf(board) !== 'asking') return board;
  const line = extend(board.line, uci, 'me');
  return line ? set(board, { trying: uci, reply: null }, { line, clue: null }) : board;
}

/** The step whose question waits for its move, also while the player looks back along the line. Null when none does, and while a move is being looked at. */
export function openStep(board: Board): string | null {
  const subject = subjectOf(board);
  if (!subject?.walk || subject.trying || isFound(subject.reply)) return null;
  const { status, board: event } = subject.walk;
  return status === 'going' && event.kind === 'find_move' ? event.id : null;
}

/** What an answer marks. The question stands at the end of the line, and the player can be looking back from there. */
const marksOf = ({ line }: Board, { arrows, highlights }: WalkReply) => (arrows.length + highlights.length > 0 ? { fen: endFen(line), arrows, squares: highlights } : null);

/** What came of it. Only the lesson's own move stays on the board. */
export function walkTried(board: Board, uci: string, reply: WalkReply): Board {
  if (subjectOf(board)?.trying !== uci) return board;
  if (reply.result === 'right') return set(board, { trying: null, reply, going: true }, { clue: marksOf(board, reply) });
  const back = untried(board);
  return set(back, { reply }, { clue: marksOf(back, reply) });
}

/** Takes the move back that is being looked at. */
export function untried(board: Board): Board {
  if (!subjectOf(board)?.trying) return board;
  const moves = board.line.moves.slice(0, -1);
  return set(board, { trying: null }, { line: { ...board.line, moves, cursor: moves.length } });
}

/** A clue, or the answer itself, which is then played. */
export function walkHelped(board: Board, reply: WalkReply): Board {
  if (!openStep(board)) return board;
  if (reply.result !== 'shown') return set(board, { reply }, { clue: marksOf(board, reply) });
  const answer = lineFrom(endFen(board.line), reply.line, 'coach').moves.map((move, index) => ({ ...move, note: reply.line[index]!.says }));
  return set(board, { reply, going: true, from: board.line.moves.length }, { line: { ...board.line, moves: [...board.line.moves, ...answer] }, clue: null });
}

/** The question on the board, or null when the lesson asks nothing now. */
export const walkQuestion = (board: Board): string | null => (phaseOf(board) === 'asking' ? (subjectOf(board)!.walk!.board.prompt ?? '') : null);

// ---------- in a thread ----------

/** The lesson of a thread that is still going on: the one on show, or else the one opened last. */
export function walkOf(thread: Pick<Thread, 'boards' | 'active'>): Board | null {
  const open = thread.boards.filter((board) => board.subject.kind === 'walk' && phaseOf(board) !== 'done');
  return open.find((board) => board.id === thread.active) ?? open.at(-1) ?? null;
}

/**
 * What the coach has offered, where that is of use: a clue for a puzzle, or the next step of a lesson, says nothing beside a
 * game that was pasted into the same thread. It is there again with the puzzle, or beside it.
 */
export function choicesHere(thread: Thread): Choices | null {
  const { choices, active } = thread;
  const seen = pairOf(thread) ?? [active];
  return choices?.at !== undefined && !seen.includes(choices.at) ? standing(choices) : choices;
}

/** The conversation, without what the coach has asked unbidden about a puzzle that is not here: it waits with its answers. */
export function chatHere(thread: Thread): Thread['chat'] {
  const { chat } = thread;
  const last = chat.items.at(-1);
  const waits = choicesHere(thread) !== thread.choices && last?.kind === 'assistant' && last.board;
  return waits ? { ...chat, items: chat.items.slice(0, -1) } : chat;
}

/** What can be pressed now. While a step is still being played it waits, so that nothing is asked too early. */
export function choicesNow(thread: Thread): Choices | null {
  const board = thread.boards.find((one) => one.id === thread.active);
  return board && !board.trial && !board.show && phaseOf(board) === 'showing' ? null : choicesHere(thread);
}

/** The first of them in the words of a button: "Next: the queen" is "Next lesson" there, because the coach has its name. */
export function followsOf(choices: Choices | null): string | null {
  const label = choices?.options[0]?.label;
  if (!label) return null;
  return label.startsWith('Next: ') ? 'Next lesson' : label.replace(/(: | from memory$).*/, '');
}
