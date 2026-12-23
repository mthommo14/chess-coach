// A clue for a puzzle that is no longer on the board. Pure.
import { chatReducer } from '@/features/chat/chatReducer';

import type { Thread } from '../store/model';
import { sessionOf } from '../store/subjects';
import { boardOf } from '../store/threads';

export const CLUE = 'Give me a clue';

/** A clue that could not be given is of no use once another puzzle is there: the question goes, with what went wrong. */
export function withoutLateClue(thread: Thread): Thread {
  const { chat } = thread;
  const at = chat.items.findIndex(({ id }) => id === chat.error?.retryOf);
  const asked = chat.items[at];
  if (asked?.kind !== 'user' || asked.text !== CLUE || !asked.board?.puzzle) return thread;
  if (asked.board.puzzle.puzzle_id === sessionOf(boardOf(thread))?.puzzle?.puzzle.id) return thread;
  return { ...thread, chat: { ...chatReducer(chat, { type: 'dismiss_error' }), items: chat.items.slice(0, at) } };
}
