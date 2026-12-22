import type { Move } from '@/api/types';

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
