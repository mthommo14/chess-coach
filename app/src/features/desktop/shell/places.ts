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
