// A game between two AIs, or against one, in words: who is who, how it ended and why it waits. Pure.
import type { AiGameSummary, Color } from '@/api/types';

import { upperFirst } from './format';
import { colorName, other } from './store/model';

type Sides = Pick<AiGameSummary, 'white' | 'black'>;

/** "Stockfish, step 3" where more words follow: "Stockfish at step 3 is winning". */
export const leading = (name: string) => name.replace(', step ', ' at step ');

/** A side as the first word of a sentence. An AI against itself goes by its colour. */
export const called = ({ white, black }: Sides, color: Color): string => (white.id === black.id ? colorName(color) : leading((color === 'white' ? white : black).name));

/** The same side as the last word of one. */
const calledLast = ({ white, black }: Sides, color: Color): string => {
  const [{ id, name }, them] = color === 'white' ? [white, black] : [black, white];
  if (id === 'you') return 'you';
  // "Stockfish at step 10 beat step 9".
  return sameFamily(name, them.name) ? name.split(', ')[1]! : name;
};
const sameFamily = (one: string, two: string) => [one, two].every((name) => name.startsWith('Stockfish, step '));

export const wonBy = ({ result }: Pick<AiGameSummary, 'result'>): Color | null => (result === '1-0' ? 'white' : result === '0-1' ? 'black' : null);

/** "Opus 5.6 beat Opus 5.5". Null while nobody has won and it is no draw. */
export function outcomeOf(game: Sides & Pick<AiGameSummary, 'result'>): string | null {
  const winner = wonBy(game);
  const itself = game.white.id === game.black.id;
  if (winner) return itself ? `${colorName(winner)} won, ${leading(game.white.name)} against itself` : `${called(game, winner)} beat ${calledLast(game, other(winner))}`;
  if (game.result !== '1/2-1/2') return null;
  return itself ? `${leading(game.white.name)} drew with itself` : `${called(game, 'white')} drew with ${calledLast(game, 'black')}`;
}

const NO_PROGRESS = 'Fifty moves without a capture or a pawn move';
/** Where the server's own words are not those of a person at the board. */
const ENDINGS: Readonly<Record<string, string>> = {
  'insufficient material': 'Neither side can give mate any more',
  'fifty moves': NO_PROGRESS,
  'seventyfive moves': NO_PROGRESS,
  stopped: 'Ended early',
  'no legal move given': 'No legal move in three tries',
};

/** How it ended, as the beginning of a sentence: "Checkmate". */
export function endingWords({ ended_by: how }: Pick<AiGameSummary, 'ended_by'>): string | null {
  return how ? (ENDINGS[how] ?? upperFirst(how)) : null;
}

/** Why a game waits, and what can be done about it. */
export function pauseWords(pause: AiGameSummary['pause']): string {
  if (pause?.why === 'restarted') return 'ChessBrain was closed in the middle of this game. Go on?';
  return pause?.why === 'trouble' ? pause.message : 'Paused. Go on when you like.';
}
