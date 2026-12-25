// Where a reader was in the talk of each thread, so that it opens there again. It is kept for this window, as the thread on
// show is, so that a page that is loaded again has the talk where it was. These are names of rows and numbers, and nothing
// that was said.
import { keyFor } from '@/api/player';
import { count, fields, list, text } from '@/lib/check';

/** Where a reader was in a thread. */
export interface Place {
  /** The first row in sight, and how far under the top it began. */
  readonly row: string;
  readonly under: number;
  /** Where it followed: at the start of the newest part, or at the end. Null when the reader had released it. */
  readonly at: 'start' | 'end' | null;
  /** The question that has room under it, so that it can stand at the top. */
  readonly sent: string | null;
  /** The room there was, as the list was given it. It stays when the app has said something to the question. */
  readonly room: string;
}

/** In so many threads the place is remembered. */
const MOST = 100;

const key = () => keyFor('chess-coach.places.v1');

function readPlace(value: unknown): Place | null {
  const kept = fields(value);
  const row = text(kept.row);
  if (row === null) return null;
  return { row, under: count(kept.under), at: kept.at === 'start' || kept.at === 'end' ? kept.at : null, sent: text(kept.sent), room: text(kept.room) ?? '' };
}

function load(): Map<string, Place> {
  try {
    return new Map(
      list(JSON.parse(window.sessionStorage.getItem(key()) ?? 'null')).flatMap((one) => {
        const [thread, place] = [text(list(one)[0]), readPlace(list(one)[1])];
        return thread !== null && place ? [[thread, place] as const] : [];
      }),
    );
  } catch {
    return new Map(); // unreadable, or no storage
  }
}

const places = load();

export const placeLeft = (thread: string): Place | null => places.get(thread) ?? null;

export function leaveAt(thread: string, place: Place | null) {
  places.delete(thread);
  if (place) places.set(thread, place);
  if (places.size > MOST) places.delete(places.keys().next().value!);
  try {
    window.sessionStorage.setItem(key(), JSON.stringify([...places]));
  } catch {
    // It holds for as long as the page is open.
  }
}

/** The row that stood first when the reader left a thread, and the question that had room under it. */
export const rowsLeft = (thread: string): readonly string[] => {
  const place = places.get(thread);
  return place ? [place.row, ...(place.sent === null ? [] : [place.sent])] : [];
};
