// What the coach opens with before anything is said: a moment of a recent game to look at again. Pure.
// It never says what the better move was.
import type { Color, GameReview, GameSummary } from '@/api/types';

import { plyName } from './format';
import { positions } from './reviewModel';

export interface Idea {
  /** Also the id of the board's activity while the position is on it, so the board is known to be the app's own. */
  readonly id: string;
  readonly game: string;
  readonly ply: number;
  /** The player's own move in this position, which another try stands in for. Null when they had none. */
  readonly askPly: number | null;
  readonly fen: string;
  readonly orientation: Color;
  readonly lastMove: { readonly from: string; readonly to: string } | null;
  /** Names the position when the board is spoken of. */
  readonly label: string;
  readonly title: string;
  /** How the game went, the move and what it cost, and the question, for the middle one to stand out. */
  readonly said: readonly [game: string, cost: string, question: string];
}

const PREFIX = 'idea:';
export const isIdea = (activityId: string) => activityId.startsWith(PREFIX);

/** How many games to look through for a blunder. */
const LOOK_BACK = 3;

/** The games worth reading for a blunder, newest first; when none has one, the newest for its turning point. */
export function gamesToRead(games: readonly GameSummary[]): string[] {
  const analysed = games.filter((game) => game.analysed);
  const blundered = analysed.slice(0, LOOK_BACK).filter((game) => (game.blunders ?? 0) > 0);
  const read = blundered.map((game) => game.id);
  if (analysed[0] && !read.includes(analysed[0].id)) read.push(analysed[0].id);
  return read;
}

const INSTEAD = 'What would you play instead? Try your move on the board.';
const NOW = 'What would you play now? Try your move on the board.';
const RESULT = { won: 'You won this one against', lost: 'You lost this one to', drew: 'You drew this one with' } as const;

export function blunderIdea(review: GameReview): Idea | null {
  const moment = review.moments.find((one) => one.by === 'you' && one.label === 'Blunder');
  if (!moment) return null;
  const fell = `${moment.move} took your win chance from ${Math.round(moment.win_before)}% to ${Math.round(moment.win_after)}%`;
  const opening = `${RESULT[review.outcome]} ${review.opponent}`;
  return at(review, moment.ply, moment.ply, moment.ply - 1, [review.outcome === 'lost' ? `${opening}.` : `${opening}, but`, `${fell}.`, INSTEAD]);
}

/** The move the game turned on, whoever played it. After one of theirs, it is the player's move on the board. */
export function turningIdea(review: GameReview): Idea | null {
  const ply = review.report?.turning_ply ?? null;
  const move = ply === null ? undefined : review.moves[ply - 1];
  if (ply === null || !move) return null;
  const before = Math.round(review.moves[ply - 2]?.win ?? 50);
  const mine = move.by === 'you';
  const next = review.moves[ply];
  const askPly = mine ? ply : next?.by === 'you' ? next.ply : null;
  const question = mine ? INSTEAD : askPly === null ? '' : NOW;
  const cost = `It turned on ${plyName(ply, move.san)}: your win chance went from ${before}% to ${Math.round(move.win)}%.`;
  return at(review, ply, askPly, mine ? ply - 1 : ply, [`${RESULT[review.outcome]} ${review.opponent}.`, cost, question]);
}

function at(review: GameReview, ply: number, askPly: number | null, shown: number, said: Idea['said']): Idea | null {
  const position = positions(review.moves)[shown];
  if (!position) return null;
  return {
    id: `${PREFIX}${review.id}:${ply}`,
    game: review.id,
    ply,
    askPly,
    fen: position.fen,
    orientation: review.color,
    lastMove: position.lastMove,
    label: `Move ${Math.ceil(ply / 2)} against ${review.opponent}`,
    title: `Look at move ${Math.ceil(ply / 2)} again`,
    said,
  };
}
