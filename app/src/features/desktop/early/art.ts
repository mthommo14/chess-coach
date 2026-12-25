// The pieces that the player chose, kept in this browser as they are drawn. As files they would only be there when the
// browser has a moment for them, and while it reads the app it has none. keep.ts writes them, and draw.ts draws with them.
import { fields, text } from '@/lib/check';

const KEY = 'chess-coach.pieces.v1';
export const CODES = ['wP', 'wN', 'wB', 'wR', 'wQ', 'wK', 'bP', 'bN', 'bB', 'bR', 'bQ', 'bK'] as const;

export interface Art {
  readonly set: string;
  /** The app that kept them, whose next version can have others. */
  readonly version: string | null;
  /** Each a whole drawing by itself, which a browser shows as a picture and never runs. */
  readonly drawn: Readonly<Record<string, string>>;
}

export function keptArt(): Art | null {
  try {
    const { set, version, drawn } = fields(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    const all = fields(drawn);
    if (typeof set !== 'string' || CODES.some((code) => typeof all[code] !== 'string')) return null;
    return { set, version: text(version), drawn: all as Record<string, string> };
  } catch {
    return null; // unreadable, or no storage
  }
}

export function keepArt(art: Art) {
  try {
    localStorage.setItem(KEY, JSON.stringify(art));
  } catch {
    // The room is full or closed. The pieces come as files.
  }
}
