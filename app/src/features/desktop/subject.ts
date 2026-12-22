// What a part of the conversation is about, so an answer is never read beside another board. Pure.
import type { BoardEvent, Color } from '@/api/types';
import type { TranscriptItem, UserItem } from '@/features/chat/chatReducer';
import { placeName } from '@/features/practice/practiceModel';

export interface Subject {
  readonly name: string;
  readonly fen: string;
  readonly orientation: Color;
  readonly puzzleId: string | null;
  /** What the coach had put on the board, when that is the subject. */
  readonly event: BoardEvent | null;
}

const ofEvent = (event: BoardEvent): Subject => ({ name: event.caption, fen: event.fen, orientation: event.orientation, puzzleId: null, event });

/** What was on the board when a message was sent. Null when it went without a position. */
export function messageSubject(item: UserItem): Subject | null {
  const { board } = item;
  const name = board ? (item.about ?? placeName(board.fen)) : null;
  return board && name ? { name, fen: board.fen, orientation: board.orientation, puzzleId: board.puzzle?.puzzle_id ?? null, event: null } : null;
}

const shownIn = (item: TranscriptItem | undefined): BoardEvent[] =>
  item?.kind === 'assistant' ? item.parts.flatMap((part) => (part.kind === 'board' ? [part.event] : [])) : [];

/** What the newest answer is about: the last thing it put on the board, or else the board it was asked with. */
export function chatSubject(items: readonly TranscriptItem[]): Subject | null {
  const last = shownIn(items.at(-1)).at(-1);
  if (last) return ofEvent(last);
  const asked = items.findLast((item) => item.kind === 'user');
  if (!asked) return null;
  const event = asked.board?.event_id ? items.flatMap(shownIn).find((one) => one.id === asked.board!.event_id) : undefined;
  return event ? ofEvent(event) : messageSubject(asked);
}

/** What a message is about, where that is news: not when the message before had the same subject, or the answer just above shows it. */
export function newSubject(items: readonly TranscriptItem[], item: UserItem): string | null {
  const subject = messageSubject(item);
  if (!subject) return null;
  const at = items.indexOf(item);
  if (shownIn(items[at - 1]).some((event) => event.id === item.board?.event_id)) return null;
  const before = items.slice(0, Math.max(0, at)).findLast((one) => one.kind === 'user');
  return before && messageSubject(before)?.name === subject.name ? null : subject.name;
}
