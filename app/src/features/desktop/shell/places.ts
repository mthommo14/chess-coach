import type { IconName } from '../Icon';
import type { LibraryView as Place } from '../store/model';
import type { LibraryView } from '../store/old';
import { closeLibrary, openLibrary } from '../store/tabs';
import { workspace } from '../store/workspace';

/** The header, in order. Null is the board itself. */
export const PLACES: readonly { readonly view: LibraryView | null; readonly label: string; readonly icon: IconName }[] = [
  { view: null, label: 'Board', icon: 'board' },
  { view: 'games', label: 'Games', icon: 'library' },
  { view: 'puzzles', label: 'Puzzles', icon: 'puzzle' },
  { view: 'openings', label: 'Openings', icon: 'book-open' },
  { view: 'progress', label: 'Progress', icon: 'chart-no-axes-combined' },
];

/** A library opens in the left pane, and the board stays as it is. */
export const visit = (view: LibraryView | null) => workspace.update((space) => (view === null ? closeLibrary(space) : openLibrary(space, view)));

/** What the sidebar says at the right of a place, when it is known and there is something to say. */
export interface PlaceFacts {
  /** The player's first name or username. */
  readonly name: string | null;
  readonly games: number | null;
  /** Puzzles that went wrong and are due to come back. */
  readonly due: number | null;
  readonly live: boolean;
}

/** The library under the threads, in order. */
export const sidePlaces = ({ name, games, due, live }: PlaceFacts): readonly { readonly view: Place; readonly label: string; readonly icon: IconName; readonly fact: string | null }[] => [
  { view: 'games', label: 'Games', icon: 'swords', fact: games ? games.toLocaleString('en') : null },
  { view: 'puzzles', label: 'Puzzles', icon: 'puzzle', fact: due ? `${due} to repeat` : null },
  { view: 'lessons', label: 'Lessons', icon: 'graduation-cap', fact: null },
  { view: 'ai', label: 'AI games', icon: 'bot', fact: live ? '1 live' : null },
  { view: 'encyclopedia', label: 'Encyclopedia', icon: 'book-open', fact: null },
  { view: 'progress', label: 'Progress', icon: 'trending-up', fact: null },
  { view: 'you', label: name ?? 'You', icon: 'user', fact: null },
];
