import type { Move, PuzzleGame } from '@/api/types';

/**
 * Moves in SAN with move numbers, starting from `fen`, the way a club player writes them and the
 * backend's explanations do: "11.Ne7+ Kh8 12.Nxc8" or "4...Qg5".
 */
export function formatLine(fen: string, moves: readonly Move[]): string {
  const fields = fen.split(' ');
  let moveNumber = Number(fields[5] ?? 1);
  let whiteToMove = fields[1] !== 'b';
  const parts: string[] = [];
  moves.forEach((move, index) => {
    if (whiteToMove) parts.push(`${moveNumber}.${move.san}`);
    else parts.push(index === 0 ? `${moveNumber}...${move.san}` : move.san);
    if (!whiteToMove) moveNumber += 1;
    whiteToMove = !whiteToMove;
  });
  return parts.join(' ');
}

/** "Your game vs example_friend (1150)", without the brackets when a pasted game does not say the rating. */
export const gameHeading = ({ opponent, opponent_rating: rating }: Pick<PuzzleGame, 'opponent' | 'opponent_rating'>): string =>
  rating === null ? `Your game vs ${opponent}` : `Your game vs ${opponent} (${rating})`;

/** The link to the game where it was played, named by its site. Null for a pasted game, which has no address. */
export function gameLink({ url }: Pick<PuzzleGame, 'url'>): { readonly url: string; readonly label: string } | null {
  const site = url === null ? null : /^https:\/\/(?:www\.)?([^/:?#]+)/.exec(url)?.[1];
  return url && site ? { url, label: `Open the game on ${site}` } : null;
}
