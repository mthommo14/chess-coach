// A piece that was lost a moment ago against Stockfish, for one quiet line in the talk. The rules say what was taken and
// Stockfish says that it was not given on purpose: whoever gives a queen for a mate has lost nothing. Pure but for the hook.
import { useSyncExternalStore } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';

import type { TranscriptItem } from '@/features/chat/chatReducer';

import { useAppearance } from '../../appearance';
import type { Offer, Offers } from '../../coach/offers';
import { analysisOf, engine, type EngineState } from '../../engine/engine';
import type { Board } from '../../store/model';
import { isAgainst, leadOf, playEnding } from '../../store/play';
import { PIECE_NAMES, riskOf } from './risk';

export interface Loss {
  readonly piece: PieceSymbol;
  readonly square: string;
  /** What the player's own move took. */
  readonly got: PieceSymbol | null;
  /** The position before that move, and the one after the answer. */
  readonly before: string;
  readonly now: string;
}

/**
 * The piece that the last move of Stockfish took and that the player's move before had left there. Never by the clock,
 * where there is no time for it, and not when they were warned and left it, or when it was the good move of a puzzle.
 */
export function lossOf(board: Board): Loss | null {
  const { subject, line, trial, show } = board;
  const { moves, start, cursor } = line;
  const [mine, answer] = [moves.at(-2), moves.at(-1)];
  if (subject.kind !== 'play' || !isAgainst(board) || subject.clock || trial || show || cursor < moves.length) return null;
  if (mine?.by !== 'me' || answer?.by !== 'engine' || moves.length - 1 === leadOf(board) || subject.warned === moves.length - 1) return null;
  const square = answer.uci.slice(2, 4);
  const taken = new Chess(mine.fen).get(square as Square);
  if (!taken || taken.type === 'p' || playEnding(board) !== null) return null;
  const before = moves.at(-3)?.fen ?? start;
  const risk = riskOf(before, mine.uci);
  if (risk?.square !== square) return null;
  const got = new Chess(before).get(mine.uci.slice(2, 4) as Square)?.type ?? null;
  return { piece: taken.type, square, got, before, now: answer.fen };
}

/** What it has to cost in Stockfish's eyes, in centipawns. */
const COSTS = 200;
/** Where the position before was not looked at for long enough: so far behind is nobody who gave a piece for something. */
const BEHIND = 150;
/** Before this it changes its mind too often. */
const SURE = 10;

/** Whether Stockfish holds it for a loss too. Without its word nothing is said. */
export function isLoss({ before, now }: Pick<Loss, 'before' | 'now'>, side: Board['side'], state: EngineState, lines: number): boolean {
  const worth = (fen: string): number | null => {
    const found = analysisOf(state, fen, lines) ?? analysisOf(state, fen);
    const cp = found && (found.depth >= SURE || found.finished > 0) ? found.lines[0]?.cp : undefined;
    return cp === undefined ? null : side === 'white' ? cp : -cp;
  };
  const [was, is] = [worth(before), worth(now)];
  if (is === null) return false;
  return was === null ? is <= -BEHIND : was - is >= COSTS;
}

/** "Your queen on f7 was taken, and you got a pawn for it." */
export const lossWords = ({ piece, square, got }: Loss): string => `Your ${PIECE_NAMES[piece]} on ${square} was taken${got ? `, and you got a ${PIECE_NAMES[got]} for it` : ''}.`;

const whyWords = ({ piece }: Loss): string => `Why did I lose my ${PIECE_NAMES[piece]}?`;

/**
 * What can be done about it. `near` is the talk of a phone, which has said that the piece was lost. Beside a board the bar
 * has said it, with "Take it back", and here is only what the bar has not. Once it was asked why, it is not offered again
 * under the answer.
 */
export function lossOffers(loss: Loss | null | undefined, items: readonly TranscriptItem[], near: boolean): Offers | null {
  if (!loss) return null;
  const why = whyWords(loss);
  const last = items.findLast((item) => item.kind === 'user');
  const offer = (label: string, set: Partial<Offer> = {}): Offer => ({ label, message: label, detail: null, start: null, ...set });
  return {
    prompt: null,
    options: [
      ...(near ? [offer('Take it back', { act: { kind: 'takeBack' } })] : []),
      ...(last?.kind === 'user' && last.text === why ? [] : [offer(near ? 'Why?' : why, { message: why })]),
      offer('Stop telling me', { act: { kind: 'noWarnings' } }),
    ],
  };
}

/** The loss to speak of on this board. "Speaks up" under You turns it off, and then it is not looked for. */
export function useLoss(board: Board): Loss | null {
  const { speaksUp, lines } = useAppearance();
  const loss = speaksUp ? lossOf(board) : null;
  // One word of Stockfish's, which finds something new many times a second.
  const sure = useSyncExternalStore(engine.subscribe, () => loss !== null && isLoss(loss, board.side, engine.get(), lines));
  return sure ? loss : null;
}
