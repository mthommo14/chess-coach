// What is said and offered about a game between AIs beyond the sides' own words: what Stockfish made of a move, how the
// game came out, and what can be done with it now. Pure.
import type { AiGame, AiMove, Color } from '@/api/types';

import { endingWords, outcomeOf } from '../aiModel';
import { plural } from '../format';
import { gradeOf, isBad } from '../reviewModel';
import { fenAt, isOver, moveName, nameAt } from '../store/line';
import { colorName, type Board, type Line } from '../store/model';

/** Under a move, apart from the side's own words, which were written before Stockfish saw it. `fen` is the board before it. */
export function noteOn({ refused, label, comment, best, san }: AiMove, fen: string): string | null {
  const bad = label && comment && isBad(gradeOf({ label, mark: null }));
  return (
    [
      refused.length > 0 && `Tried ${refused.join(' and ')} first, which is not allowed.`,
      bad && `Stockfish: ${comment}${best && best !== san ? ` ${moveName(fen, best)} was better.` : ''}`,
    ]
      .filter(Boolean)
      .join(' ') || null
  );
}

/** Who played a move. Those from before the player took a side were not theirs. */
export const moverOf = (game: Pick<AiGame, 'white' | 'black' | 'from'>, color: Color, ply: number): string => (game[color].id === 'you' && ply <= (game.from?.ply ?? 0) ? colorName(color) : game[color].name);

/** Nobody in it says why they move, so a row for every move would say nothing. */
export const isSilent = ({ white, black }: Pick<AiGame, 'white' | 'black'>): boolean => ![white, black].some(({ id }) => id.startsWith('claude-'));
export const SILENT = 'Stockfish does not say why it plays a move. When the game is over, the moves that cost something stand here.';

/** How the game came out, once Stockfish has looked at all of it. */
export function endOf(game: AiGame, line: Pick<Line, 'start' | 'moves'>): string | null {
  if (game.status !== 'done') return null;
  const outcome = outcomeOf(game);
  if (!outcome) return `The game was ended after ${plural(Math.ceil(game.moves.length / 2), 'move')}, before anybody had won.`;
  const turned = game.turning_ply === null ? null : nameAt(line, game.turning_ply);
  const { white, black } = game;
  const accuracy = white.accuracy == null || black.accuracy == null ? null : `Accuracy: ${Math.round(white.accuracy)} for White, ${Math.round(black.accuracy)} for Black.`;
  const how = endingWords(game);
  return [how && `${how}.`, `${outcome}.`, turned && `It turned on ${turned}.`, accuracy, 'One game does not show who is stronger.'].filter(Boolean).join(' ');
}

export type AiOffer =
  | { readonly kind: 'go'; readonly label: string; readonly ply: number }
  | { readonly kind: 'tell'; readonly label: string; readonly what: 'resume' | 'stop' }
  | { readonly kind: 'play'; readonly label: string }
  | { readonly kind: 'say'; readonly label: string };

const say = (label: string): AiOffer => ({ kind: 'say', label });

/** What can come next. The questions do not depend on the move, so that nothing jumps while the game goes on. */
export function aiOffers({ subject, line }: Board, game: AiGame | null, asked: (words: string) => boolean): readonly AiOffer[] {
  if (subject.kind !== 'ai' || !game) return [];
  const questions = (...all: string[]) => all.filter((words) => !asked(words)).map(say);
  switch (subject.status) {
    case 'playing':
      return subject.mine === null ? questions('Who is better, and why?', 'What are the two of them trying to do?') : [];
    case 'paused':
      return [{ kind: 'tell', label: 'Go on with the game', what: 'resume' }, { kind: 'tell', label: 'End it here', what: 'stop' }];
    case 'done': {
      const { turning_ply: ply } = game;
      const turned = ply === null ? null : nameAt(line, ply);
      return [
        ...(ply !== null && turned && line.cursor !== ply ? [{ kind: 'go', label: `Show me where it turned, ${turned}`, ply } as const] : []),
        ...(ply !== null && turned && line.cursor === ply ? questions(`Why did the game turn on ${turned}?`) : []),
        ...(isOver(fenAt(line)) ? [] : [{ kind: 'play', label: 'Play it on from here' } as const]),
      ];
    }
    default:
      return [];
  }
}
