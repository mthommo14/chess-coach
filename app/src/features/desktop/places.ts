// The screens the rail and the search box lead to.
import type { IconName } from './icons';
import type { View } from './route';

export interface Place {
  readonly view: View;
  readonly label: string;
  readonly icon: IconName;
  /** The screens that belong to it. */
  readonly holds: readonly View[];
}

export const PLACES: readonly Place[] = [
  { view: 'coach', label: 'Coach', icon: 'message-square', holds: ['coach'] },
  { view: 'games', label: 'Games', icon: 'library', holds: ['games', 'review'] },
  { view: 'ai-games', label: 'AI games', icon: 'monitor', holds: ['ai-games'] },
  { view: 'puzzles', label: 'Puzzles', icon: 'puzzle', holds: ['puzzles', 'solve'] },
  { view: 'openings', label: 'Openings', icon: 'book-open', holds: ['openings', 'lesson'] },
  { view: 'progress', label: 'Progress', icon: 'chart-no-axes-combined', holds: ['progress'] },
  { view: 'appearance', label: 'Appearance', icon: 'settings', holds: ['appearance'] },
];
