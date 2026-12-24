// What was begun and is not over: a game in which a move is waited for, puzzles that are left, a lesson, an answer nobody
// has read. The start page says of the one used last what is true of it now, and lists the others. Pure.
import { placementFromFen } from '@/features/board/pieces';

import { PIECE_NAMES, riskTitle } from '../board/play/risk';
import { countWord, plural } from '../format';
import { shownFen } from '../store/line';
import { colorName, turnOf, type Board, type Thread, type Workspace } from '../store/model';
import { aboutOf, isMyMove, stateOf, titleOf } from '../store/names';
import { isGame, isTwo, playFen, warningOf } from '../store/play';
import { boardOf } from '../store/threads';
import type { ThreadColor } from '../threads';

/** A thread that waits, in words. */
export interface Stopped {
  readonly thread: string;
  /** The first line of the page when it is the one used last, and what is true under it. */
  readonly lead: string;
  readonly says: string;
  readonly title: string;
  readonly detail: string;
  readonly fen: string;
  readonly flip: boolean;
  readonly color: ThreadColor;
}

type Words = Pick<Stopped, 'lead' | 'says'>;

const upper = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;

const KINDS: Readonly<Record<string, string>> = { K: PIECE_NAMES.k, Q: PIECE_NAMES.q, R: PIECE_NAMES.r, B: PIECE_NAMES.b, N: PIECE_NAMES.n };

/** "Stockfish has just taken your knight on d5, and you are in check." Null before there is a move. */
export function lastMoveWords({ line }: Pick<Board, 'line'>): string | null {
  const last = line.moves.at(-1);
  if (!last) return null;
  const { uci, san } = last;
  const to = uci.slice(2, 4);
  const check = san.endsWith('+') ? ', and you are in check' : '';
  if (san.startsWith('O-O')) return `Stockfish has just castled${check}.`;
  if (!san.includes('x')) return `Stockfish has just moved a ${KINDS[san[0]!] ?? PIECE_NAMES.p} to ${to}${check}.`.replace(/ a (king|queen) /, ' its $1 ');
  const before = line.moves.at(-2)?.fen ?? line.start;
  // A pawn that was taken in passing did not stand where the other one went.
  const taken = placementFromFen(before).find(({ square }) => square === to)?.code[1];
  return `Stockfish has just taken your ${(taken && KINDS[taken]) || PIECE_NAMES.p} on ${to}${check}.`;
}

function ofGame(board: Board): Words | null {
  if (!isGame(board)) return null;
  const turn = turnOf(playFen(board));
  const number = playFen(board).split(' ')[5];
  if (isTwo(board)) return { lead: `${colorName(turn)} is to move`, says: `Your game for two stands at move ${number}.` };
  const risk = warningOf(board);
  if (risk) return { lead: 'Will you take it back?', says: `${riskTitle(risk)}, and Stockfish waits for your answer.` };
  if (turn === board.side) return { lead: 'It is your move', says: lastMoveWords(board) ?? 'Your game against Stockfish has not begun yet.' };
  return { lead: 'Your game goes on', says: `It stands at move ${number}, and Stockfish answers as soon as you are there.` };
}

function ofPuzzles(title: string, count: number, done: number): Words | null {
  const left = count - done;
  // One by itself is not a set, and practice without an end has none left.
  if (count < 2 || left <= 0) return null;
  if (done === 0) return { lead: `${upper(countWord(count))} puzzles wait for you`, says: `${title}. None of them is done yet.` };
  return { lead: left === 1 ? 'One puzzle is left' : `${upper(countWord(left))} puzzles are left`, says: `${title}: you have done ${done} of ${count}.` };
}

function wordsOf(thread: Thread, title: string): Words | null {
  if (thread.unread) return { lead: 'There is an answer for you', says: `It is in "${title}".` };
  const board = boardOf(thread);
  const { subject } = board;
  switch (subject.kind) {
    case 'play':
      return ofGame(board);
    case 'puzzles':
      return ofPuzzles(title, subject.count, subject.done);
    case 'walk': {
      const { walk } = subject;
      if (!walk || walk.status === 'done') return null;
      const at = walk.parts.findIndex(({ id }) => id === walk.part);
      return { lead: 'We are in the middle of a lesson', says: at !== -1 && walk.parts.length > 1 ? `${title}, part ${at + 1} of ${walk.parts.length}: ${walk.parts[at]!.name}.` : `${title} goes on from where we stopped.` };
    }
    case 'lesson':
      if (subject.done === 0 || subject.done >= subject.count) return null;
      return { lead: 'We are in the middle of a lesson', says: `${title}: you have played ${subject.done} of its ${plural(subject.count, 'line')} from memory.` };
    case 'ai':
      if (isMyMove(board)) return { lead: 'It is your move', says: `${title} waits for you.` };
      if (subject.status === 'playing') return { lead: 'Two AIs are playing', says: `${title} is going on.` };
      return subject.status === 'paused' ? { lead: 'A game between AIs waits', says: `${title} goes on when you like.` } : null;
    case 'game': {
      const [all, left] = [subject.moments?.length ?? 0, subject.toSee?.length ?? 0];
      if (left === 0 || left === all) return null;
      return { lead: left === 1 ? 'One moment is left to look at' : `${upper(countWord(left))} moments are left to look at`, says: `${title}: you have seen ${all - left} of ${all}.` };
    }
    case 'note':
      return null;
  }
}

function stoppedIn(thread: Thread, now: Date): Stopped | null {
  const title = titleOf(thread);
  const words = wordsOf(thread, title);
  if (!words) return null;
  const board = boardOf(thread);
  return { thread: thread.id, ...words, title, detail: [aboutOf(thread, now), stateOf(thread)].filter(Boolean).join('. '), fen: shownFen(board), flip: board.orientation === 'black', color: thread.color };
}

/** Everything that waits, the one used last first. */
export const stoppedOf = ({ threads }: Pick<Workspace, 'threads'>, now: Date = new Date()): readonly Stopped[] =>
  [...threads].sort((a, b) => b.used - a.used).flatMap((thread) => stoppedIn(thread, now) ?? []);
