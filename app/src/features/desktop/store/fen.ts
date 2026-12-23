// A position in the middle of somebody's words: "candidate moves in 4k3/8/8/8/8/8/4P3/4K3 w - - 0 1, please". Pure.
import { Chess } from 'chess.js';

const FEN = /(?<![\w/])(?:[pnbrqk1-8]{1,8}\/){7}[pnbrqk1-8]{1,8}(?![\w/])(?: [wb](?![\w-])(?: (?:-|[KQkq]{1,4})(?![\w-])(?: (?:-|[a-h][36])(?!\w)(?: \d+ \d+)?)?)?)?/i;

/** The first position that the words write out, whole, and null when there is none or it cannot be one. */
export function fenIn(text: string): string | null {
  const [found] = FEN.exec(text) ?? [];
  if (!found) return null;
  try {
    // Only where the pieces stand is needed. Without a side it is White's move.
    return new Chess(found.includes(' ') ? found : `${found} w`).fen();
  } catch {
    return null;
  }
}

/** The words around it, which say what somebody wants to know. */
export const withoutFen = (text: string): string => text.replace(FEN, ' ').replace(/\s+/g, ' ').replace(/^[\s:,.;-]+|[\s:,;-]+$/g, '').trim();
