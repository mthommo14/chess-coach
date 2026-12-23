// The first lessons, for whoever asks how a piece moves or how one wins. The app has them, so they are there to press
// whatever the coach says. Pure.
import type { TranscriptItem } from '@/features/chat/chatReducer';

import type { Choice, Choices } from '../store/model';

const LESSONS = { pawn: '1-pawn', rook: '2-rook', bishop: '3-bishop', queen: '4-queen', knight: '5-knight', king: '6-king' } as const;
type Piece = keyof typeof LESSONS;

/** "How does the pawn move?", "how do knights move", "How can a horse jump?" */
const ASKS = /\bhow (?:do|does|can|may|should) (?:i move )?(?:(?:the|a|an|my) )?(pawn|rook|castle|bishop|queen|knight|horse|king)s?\b(?! (?:side|safety))(?: (?:move|go|walk|jump|take|capture|work)s?\b| *\??$)/i;
const CALLED: Readonly<Record<string, Piece>> = { castle: 'rook', horse: 'knight' };

/** "how do you actually win", "What is checkmate?". "How do I win?" can be about the position on the board. */
const ASKS_HOW_TO_WIN = /\bhow (?:(?:do|can) (?:you|we|people)|does (?:one|somebody|someone)) (?:actually |really )?win(?: a game| at chess| in chess| chess)?\s*\??$|\bhow (?:do|can) i (?:actually |really )?win (?:a game|at chess|in chess)\s*\??$|\bwhat(?:'s| is) (?:a )?check ?mate\s*\??$/i;
const MATE: Choice = { label: 'Show me a checkmate', message: 'Show me a checkmate.', detail: null, start: { note: 'first-steps/7-check-and-mate', how: 'together' } };

/** The first lesson that the newest question is about. */
export function firstLesson(items: readonly TranscriptItem[]): Choice | null {
  const asked = items.findLast((item) => item.kind === 'user');
  const word = asked?.kind === 'user' ? ASKS.exec(asked.text)?.[1]?.toLowerCase() : undefined;
  if (!word) return asked?.kind === 'user' && ASKS_HOW_TO_WIN.test(asked.text.trim()) ? MATE : null;
  const piece = CALLED[word] ?? (word as Piece);
  return { label: `Show me how the ${piece} moves`, message: `Show me how the ${piece} moves.`, detail: null, start: { note: `first-steps/${LESSONS[piece]}`, how: 'together' } };
}

/** The answers there are, with that lesson before them unless it is among them. */
export function withLesson<One extends Choices>(choices: One | null, items: readonly TranscriptItem[]): One | Choices | null {
  const lesson = firstLesson(items);
  if (!lesson || choices?.options.some(({ start }) => start?.note === lesson.start!.note)) return choices;
  return { prompt: choices?.prompt ?? null, options: [lesson, ...(choices?.options ?? [])] };
}
