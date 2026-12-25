// A talk that went on over several days has the day over the first question of each. Pure.
import { dayText } from '../format';
import type { Entry } from './messages';

/**
 * The headings, by the id of the question that each stands over. A talk of today has none. What is asked about a move
 * stands beside that move, so an older question can come after a newer one, and that begins no day.
 */
export function daysOf(entries: readonly Entry[], now: Date = new Date()): ReadonlyMap<string, string> {
  const days = new Map<string, string>();
  let day = 'Today';
  let newest = 0;
  for (const entry of entries) {
    if (entry.kind !== 'item' || entry.item.kind !== 'user') continue;
    const { id, createdAt } = entry.item;
    const time = Date.parse(createdAt);
    if (!(time > newest)) continue;
    newest = time;
    const of = dayText(createdAt, now);
    if (of !== day) days.set(id, of);
    day = of;
  }
  return days;
}
