import type { IconName } from '../Icon';
import type { LibraryView } from '../store/model';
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
