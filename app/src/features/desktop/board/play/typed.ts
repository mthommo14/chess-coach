// A move that is typed where words are typed: "Nf3", "nf3", "e2e4", "0-0", "exd5". Pure. Anything that does not look like
// one move and nothing else is for the coach.
import { Chess } from 'chess.js';

export type Typed =
  | { readonly uci: string }
  /** It reads as a move, and cannot be played. */
  | { readonly says: string };

const MOVE = /^(?:\d+\s*\.+\s*)?((?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBN])?|O-O-O|O-O|0-0-0|0-0))[+#!]*$/i;

const bare = (san: string) => san.replace(/[x+#=!]/g, '').replaceAll('0', 'O');

export function typedMove(fen: string, words: string): Typed | null {
  const typed = MOVE.exec(words.trim())?.[1];
  if (!typed) return null;
  const chess = new Chess(fen);
  const name = bare(typed);
  const moves = chess.moves({ verbose: true }).map(({ san, from, to, promotion = '' }) => {
    const uci = `${from}${to}${promotion}`;
    // A pawn becomes a queen unless something else is said.
    return { uci, to, san: bare(san), names: [bare(san), uci, ...(promotion === 'q' ? [`${from}${to}`, bare(san).slice(0, -1)] : [])] };
  });
  // As it was typed first, so that "bc3" is the pawn's when both the pawn and the bishop can take there.
  const same = moves.find(({ names }) => names.includes(name)) ?? moves.find(({ names }) => names.some((one) => one.toLowerCase() === name.toLowerCase()));
  if (same) return { uci: same.uci };
  const to = /[a-h][1-8](?=[QRBN]?$)/i.exec(name)?.[0].toLowerCase();
  const several = moves.filter((one) => one.to === to && one.san[0] === name[0]!.toUpperCase());
  if (several.length > 1) return { says: `Two pieces can go to ${to}. Type ${several.map(({ san }) => san).sort().join(' or ')}.` };
  return { says: chess.inCheck() ? 'You are in check, and that does not help.' : 'That is not a move here.' };
}
