// The word before a piece is lost: who hears it, and what can be answered. Pure.
import type { LevelName } from '@/api/types';

import type { Appearance } from '../../appearance';
import type { Offer, Offers } from '../../coach/offers';
import type { Board, Thread } from '../../store/model';
import { warningOf } from '../../store/play';
import { riskWords } from './risk';

/** "Speaks up" under You: never is silence, often is for everybody, and rarely is for who is new or has asked the coach to watch. */
export const warns = ({ speaksUp }: Pick<Appearance, 'speaksUp'>, level: LevelName | null, { watch }: Pick<Thread, 'watch'>): boolean =>
  speaksUp === 'often' || (speaksUp === 'rarely' && (watch !== null || level === 'new' || level === 'beginner'));

const offer = (label: string, kind: 'takeBack' | 'letStand' | 'noWarnings'): Offer => ({ label, message: label, detail: null, start: null, act: { kind } });

/** Whether they take it back, while Stockfish waits. */
export function warningOffers(board: Board): Offers | null {
  const risk = warningOf(board);
  if (!risk || board.trial || board.show) return null;
  return { prompt: `${riskWords(risk)} Take it back?`, options: [offer('Take it back', 'takeBack'), offer('Leave it', 'letStand'), offer('Stop warning me', 'noWarnings')] };
}
