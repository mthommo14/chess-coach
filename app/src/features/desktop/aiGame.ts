// Reading a game between two models. Pure.
import type { AiGame, AiMove } from '@/api/types';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { START, type Costly, type Grade } from './reviewModel';

export interface AiPosition {
  readonly fen: string;
  readonly lastMove: { readonly from: string; readonly to: string } | null;
}

/** The position after each ply, the start first. */
export function aiPositions(moves: readonly AiMove[]): AiPosition[] {
  const all: AiPosition[] = [{ fen: START, lastMove: null }];
  for (const { uci } of moves) {
    all.push({ fen: playUci(all.at(-1)!.fen, uci)?.fen ?? all.at(-1)!.fen, lastMove: { from: uci.slice(0, 2), to: uci.slice(2, 4) } });
  }
  return all;
}

export const moveGrade = (move: AiMove): Grade | null => (move.label ? (move.label.toLowerCase() as Grade) : null);

const COSTLY: ReadonlySet<Grade | null> = new Set(['inaccuracy', 'mistake', 'blunder']);

/** What either side gave away: neither is the player, so both count. */
export function aiCostly(moves: readonly AiMove[]): Costly[] {
  return moves.flatMap((move) => {
    const grade = moveGrade(move);
    return grade && COSTLY.has(grade) ? [{ ply: move.ply, grade }] : [];
  });
}

export function winnerName({ result, white, black }: Pick<AiGame, 'result' | 'white' | 'black'>): string | null {
  return result === '1-0' ? white.name : result === '0-1' ? black.name : null;
}

export const endText = ({ result, ended_by }: Pick<AiGame, 'result' | 'ended_by'>) => `${result === '1/2-1/2' ? '½-½' : result}${ended_by.startsWith('no ') ? ',' : ' by'} ${ended_by}`;
