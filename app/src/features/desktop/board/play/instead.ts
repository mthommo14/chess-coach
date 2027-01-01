// A game from just before a move of one that was analysed, for when something else should have been played there. Pure.
import type { Color, GameReview, Strength } from '@/api/types';

import { moveName } from '../../store/line';
import type { Opponent } from '../../store/model';
import { againstWhom } from './wishes';

export interface Before {
  readonly fen: string;
  readonly side: Color;
  /** "14.Bxf7". */
  readonly move: string;
}

/** Where the game stood before the move at this ply, which was the player's. */
export function fromBefore({ moves, color }: Pick<GameReview, 'moves' | 'color'>, ply: number): Before | null {
  const move = moves[ply - 1];
  return move?.by === 'you' ? { fen: move.fen_before, side: color, move: moveName(move.fen_before, move.san) } : null;
}

interface Choice {
  readonly id: string;
  readonly opponent: Opponent;
  readonly label: string;
  readonly detail: string;
}

/** Whom it can be played against. The opponent of that game comes first, where their rating says how strong they were. */
export function asOpponent({ opponent, opponent_level: step }: Pick<GameReview, 'opponent' | 'opponent_level'>, strength: Pick<Strength, 'confidence'> | null): readonly Choice[] {
  const others = againstWhom(strength).flatMap(({ value, label, detail }): Choice[] => (value === 'person' ? [] : [{ id: String(value), opponent: value, label, detail }]));
  // A server from before this says nothing of it.
  if (typeof step !== 'number') return others;
  const theirs = /^Stockfish\b/.test(opponent) ? { label: 'As in that game', detail: 'Just as strong as it was' } : { label: `Like ${opponent}`, detail: 'Going by their rating' };
  return [{ id: 'theirs', opponent: step, ...theirs }, ...others];
}
