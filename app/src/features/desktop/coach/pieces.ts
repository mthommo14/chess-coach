// The lesson about a piece, for whoever asks how it moves. The app has it, so it is there to press whatever the coach says. Pure.
import type { TranscriptItem } from '@/features/chat/chatReducer';

import type { Choice, Choices } from '../store/model';

const LESSONS = { pawn: '1-pawn', rook: '2-rook', bishop: '3-bishop', queen: '4-queen', knight: '5-knight', king: '6-king' } as const;
type Piece = keyof typeof LESSONS;

/** "How does the pawn move?", "how do knights move", "How can a horse jump?" */
const ASKS = /\bhow (?:do|does|can|may|should) (?:i move )?(?:(?:the|a|an|my) )?(pawn|rook|castle|bishop|queen|knight|horse|king)s?\b(?! (?:side|safety))(?: (?:move|go|walk|jump|take|capture|work)s?\b| *\??$)/i;
const CALLED: Readonly<Record<string, Piece>> = { castle: 'rook', horse: 'knight' };

/** The lesson about the piece that the newest question is about. */
export function pieceLesson(items: readonly TranscriptItem[]): Choice | null {
  const asked = items.findLast((item) => item.kind === 'user');
  const word = asked?.kind === 'user' ? ASKS.exec(asked.text)?.[1]?.toLowerCase() : undefined;
  if (!word) return null;
  const piece = CALLED[word] ?? (word as Piece);
  return { label: `Show me how the ${piece} moves`, message: `Show me how the ${piece} moves.`, detail: null, start: { note: `first-steps/${LESSONS[piece]}`, how: 'together' } };
}

/** The answers there are, with that lesson before them unless it is among them. */
export function withLesson<One extends Choices>(choices: One | null, items: readonly TranscriptItem[]): One | Choices | null {
  const lesson = pieceLesson(items);
  if (!lesson || choices?.options.some(({ start }) => start?.note === lesson.start!.note)) return choices;
  return { prompt: choices?.prompt ?? null, options: [lesson, ...(choices?.options ?? [])] };
}
