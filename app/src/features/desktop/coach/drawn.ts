// A long talk opens at once: its end is drawn first, with what the reader comes back to, and what was said before that is
// put over it a little at a time. The browser keeps the words in sight where they are meanwhile.
import { startTransition, useEffect, useState } from 'react';

import { answerOf, type Entry } from './messages';

/** So many of the last messages are there at once, which is more than any window shows. */
const FIRST = 24;
/** So many more are drawn at a time. */
const MORE = 30;
/** A few before a message that is needed, so that something stands over it. */
const OVER = 6;

const isIn = (entry: Entry, rows: readonly string[]): boolean =>
  entry.kind === 'told' ? rows.includes(entry.row.id) : rows.includes(entry.item.id) || (entry.item.kind === 'assistant' && answerOf(entry.item).rows.some(({ id }) => rows.includes(id)));

/** The first message that is drawn at once. `rows` are those that have to be there. */
export function firstOf(entries: readonly Entry[], rows: readonly string[]): number {
  const end = entries.length - FIRST;
  if (end <= MORE) return 0;
  const needed = rows.length === 0 ? -1 : entries.findIndex((entry) => isIn(entry, rows));
  return Math.max(0, needed === -1 ? end : Math.min(end, needed - OVER));
}

/** From which message on the talk is drawn now. */
export function useDrawn(entries: readonly Entry[], rows: () => readonly string[]): number {
  const { length } = entries;
  const [{ from, count }, setDrawn] = useState(() => ({ from: firstOf(entries, rows()), count: length }));
  // The words of a thread can come after the page is there, all at once.
  if (length !== count) setDrawn({ from: length > count + FIRST + MORE ? firstOf(entries, rows()) : Math.min(from, length), count: length });
  useEffect(() => {
    if (from === 0) return undefined;
    const timer = setTimeout(() => startTransition(() => setDrawn((now) => ({ ...now, from: Math.max(0, now.from - MORE) }))));
    return () => clearTimeout(timer);
  }, [from]);
  return from;
}
