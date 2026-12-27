// The first visit, one question at a time: who comes here, what they are called and how well they play, and the way back
// from each. An account on Chess.com or Lichess is asked for in a window over it (LinkUp.tsx). Pure.
import { sayMove } from '../../format';
import { colorName, other, START_FEN, turnOf, type Board } from '../../store/model';
import { hasBegun, owesMove, playEnding, playFen, resultOf } from '../../store/play';
import { LEVELS } from './levels';
import type { Trouble } from './link';
import type { Sought } from './told';

/** What somebody can answer to "Where shall we start?". */
export type Way = 'learn' | 'rules' | 'account' | 'play';

/** What the page asks. */
export type Step = 'start' | 'name' | 'level';

export interface Visit {
  readonly step: Step;
  readonly way: 'learn' | 'rules' | null;
  /** Whether it asks for a name. The hosted copy does not: it comes with an account, or is asked for after a first game. */
  readonly names: boolean;
  readonly name: string;
  /** An account that could not be linked now, for who goes on without it. */
  readonly sought: Sought | null;
  readonly trouble: Trouble | null;
}

export const newVisit = (names: boolean): Visit => ({ step: 'start', way: null, names, name: '', sought: null, trouble: null });

// ---------- the answers ----------

export interface Start {
  readonly way: Way;
  readonly piece: 'P' | 'N' | 'Q' | 'K';
  readonly label: string;
  readonly detail: string;
  /** What it leads to, where there is room for a small board in place of the piece. */
  readonly fen: string;
}

/** The first lesson is about the pawn. */
const LEARN: Start = { way: 'learn', piece: 'P', label: 'I have never played', detail: 'We begin with one piece', fen: '8/8/8/8/8/8/4P3/8 w - - 0 1' };
/** Morphy, Paris 1858, in the middle of the game. */
const ACCOUNT: Start = { way: 'account', piece: 'Q', label: 'I play on Chess.com or Lichess', detail: 'I look at your games with you', fen: 'r3kb1r/p2nqppp/5n2/1B2p1B1/4P3/1Q6/PPP2PPP/2KR3R b kq - 2 12' };

const STARTS: readonly Start[] = [
  LEARN,
  { way: 'rules', piece: 'N', label: 'I know the rules', detail: 'And I want to get better', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3' },
  ACCOUNT,
  { way: 'play', piece: 'K', label: 'Just let me play', detail: 'You are White, against Stockfish', fen: START_FEN },
];

/** For somebody who has moved a piece instead of answering. */
const startedOn = (fen: string): readonly Start[] => [
  { way: 'play', piece: 'K', label: 'Yes, play on', detail: 'Against Stockfish', fen },
  { ...LEARN, label: 'Teach me from the beginning' },
  { ...ACCOUNT, label: 'Look at my games', detail: 'From Chess.com or Lichess' },
];

export const startsFor = (board: Board): readonly Start[] => (hasBegun(board) ? startedOn(playFen(board)) : STARTS);

/** Who knows the rules can say how well they play. Who has never played has said it with the first answer. */
export const PLAYED = LEVELS.filter(({ level }) => level !== 'new');

/** The question of each step, with a line under it. One more player has a way back under the answers, which needs the room. */
export function questionOf({ step }: Visit, board: Board, oneMore = false): { readonly lead: string; readonly about: string | null } {
  switch (step) {
    case 'start':
      return hasBegun(board)
        ? { lead: 'You have started. Shall we play on?', about: 'Ask me anything on the way and I will show you on the board.' }
        : { lead: 'Hello. I am your chess coach.', about: oneMore ? 'Where shall we start?' : 'Ask me anything and I will show you on the board. Where shall we start?' };
    case 'name':
      return { lead: 'What shall I call you?', about: 'You can leave it empty.' };
    case 'level':
      return { lead: 'How well do you play?', about: 'I choose puzzles by it. You can change it later.' };
  }
}

/** Which of the answers was typed: its number, or its words. Null when it is something else. */
export function typedAnswer(labels: readonly string[], text: string): number | null {
  const plain = (words: string) => words.trim().toLowerCase().replace(/[.!?]+$/, '');
  const typed = plain(text);
  const at = labels.findIndex((label, index) => typed === plain(label) || typed === String(index + 1));
  return at === -1 ? null : at;
}

// ---------- from step to step ----------

/** On after an answer. "Just let me play" asks nothing, and an account is asked for over the page, so neither has a step. */
export const wayOf = (visit: Visit, way: 'learn' | 'rules'): Visit | null => {
  const at: Visit = { ...visit, way, sought: null, trouble: null };
  return visit.names ? { ...at, step: 'name' } : named(at);
};

/** On after the name: who has never played is asked nothing more. Null when that was the last question. */
export const named = (visit: Visit): Visit | null => (visit.way === 'learn' ? null : { ...visit, step: 'level', trouble: null });

/** On without the account that could not be linked now. Nobody is asked for a name on the way. */
export const without = (visit: Visit, sought: Sought): Visit => ({ ...visit, step: 'level', way: 'rules', sought, trouble: null });

/** The step before, with what was typed. Null at the first one. */
export function back(visit: Visit): Visit | null {
  if (visit.step === 'start') return null;
  return { ...visit, step: visit.step === 'level' && visit.names && !visit.sought ? 'name' : 'start', trouble: null };
}

/** How many steps there are behind this one. */
export function stepsBack(visit: Visit): number {
  const before = back(visit);
  return before ? 1 + stepsBack(before) : 0;
}

// ---------- the board ----------

export const YOURS = 'Go on, move something. The board is always yours.';

/** The line under the board: whose turn it is and what was played, in words that need no chess. */
export function noteOf(board: Board): string {
  if (!hasBegun(board)) return YOURS;
  const theirs = colorName(other(board.side));
  const result = resultOf(board);
  if (result !== null) {
    const how = playEnding(board) === 'checkmate' ? 'Checkmate. ' : '';
    return result === 'drew' ? 'The game is a draw.' : `${how}${result === 'won' ? 'You won' : `${theirs} won`}.`;
  }
  if (owesMove(board)) return `${theirs} is thinking.`;
  const last = board.line.moves.at(-1);
  return last && turnOf(playFen(board)) === board.side ? `${theirs} played ${sayMove(last.san)}. Your move.` : 'Your move.';
}
