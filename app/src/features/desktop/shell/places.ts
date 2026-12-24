import type { IconName } from '../Icon';
import type { LibraryView } from '../store/model';

/** What the sidebar says at the right of a place, when it is known and there is something to say. */
export interface PlaceFacts {
  /** The player's first name or username. Somebody who began by playing has neither yet. */
  readonly name: string | null;
  readonly games: number | null;
  /** Puzzles that went wrong and are due to come back. */
  readonly due: number | null;
  readonly live: boolean;
}

/** The library under the threads, in order. */
export const sidePlaces = ({ name, games, due, live }: PlaceFacts): readonly { readonly view: LibraryView; readonly label: string; readonly icon: IconName; readonly fact: string | null }[] => [
  { view: 'play', label: 'Play', icon: 'play', fact: null },
  { view: 'games', label: 'Games', icon: 'swords', fact: games ? games.toLocaleString('en') : null },
  { view: 'puzzles', label: 'Puzzles', icon: 'puzzle', fact: due ? `${due} to repeat` : null },
  { view: 'lessons', label: 'Lessons', icon: 'graduation-cap', fact: null },
  { view: 'ai', label: 'AI games', icon: 'bot', fact: live ? '1 live' : null },
  { view: 'encyclopedia', label: 'Encyclopedia', icon: 'book-open', fact: null },
  { view: 'progress', label: 'Progress', icon: 'trending-up', fact: null },
  { view: 'you', label: name || 'You', icon: 'user', fact: null },
];

/** What the field of the menu says while it is empty, and the pill itself where it has nothing else to say. A phone has no room for more. */
export const fieldWords = (touch: boolean): string => (touch ? 'Find anything' : 'Go anywhere, or find something');

/**
 * Whether the page is about one thing that has a board: a lesson, a note, or how the board looks. In a hand that lies in the
 * corner of the page. On a page with a list each row has a small board already, and nothing points at one of them.
 */
export function showsOne(view: LibraryView, at: string | null): boolean {
  if (at === null) return false;
  if (view === 'lessons') return at !== 'any';
  // "tactics" is a topic, "tactics/fork" a note in it, and "?fork" words that were looked up.
  return view === 'encyclopedia' ? at.includes('/') && !at.startsWith('?') : view === 'you' && at === 'looks';
}

/** Where the menu of the pill leads. */
export type Goes = LibraryView;

/** What stands for each place in a list of hits, where a row about something else has its board. */
export const PLACE_ICONS = Object.fromEntries(sidePlaces({ name: null, games: null, due: null, live: false }).map(({ view, icon }) => [view, icon])) as Readonly<Record<Goes, IconName>>;

/** The letter that leads there when nobody types. No other key of the page has one of them: `keymap.test.ts` holds that. */
export const PLACE_KEYS: Readonly<Record<Goes, string>> = { play: 'P', games: 'G', puzzles: 'U', lessons: 'L', encyclopedia: 'E', progress: 'R', ai: 'I', you: 'Y' };

/** The places in the menu, in its order. The page about the player stands below them, with the switches. */
export const MENU_PLACES: readonly { readonly goes: Goes; readonly label: string }[] = [
  { goes: 'play', label: 'Play' },
  { goes: 'games', label: 'Games' },
  { goes: 'puzzles', label: 'Puzzles' },
  { goes: 'lessons', label: 'Lessons' },
  { goes: 'encyclopedia', label: 'Encyclopedia' },
  { goes: 'progress', label: 'Progress' },
  { goes: 'ai', label: 'AI games' },
];
