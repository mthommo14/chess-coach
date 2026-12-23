// The pages of the library, by their view. The board beside a page shows what the page has open.
import { useEffect, type ComponentType } from 'react';

import { toBoard } from '../shell/Skips';
import type { LibraryView } from '../store/model';
import { AiGames } from './AiGames';
import { Encyclopedia } from './Encyclopedia';
import { Games } from './Games';
import { Lessons } from './Lessons';
import { ProgressLibrary } from './ProgressLibrary';
import { Puzzles } from './Puzzles';
import { You } from './You';

const PAGES: Readonly<Record<LibraryView, ComponentType>> = {
  games: Games,
  puzzles: Puzzles,
  lessons: Lessons,
  ai: AiGames,
  encyclopedia: Encyclopedia,
  progress: ProgressLibrary,
  you: You,
};

/** Those that are made of `Page`, which has its own room around it. The others get it here until they are, and then this goes. */
const WHOLE: ReadonlySet<LibraryView> = new Set(['games', 'puzzles', 'ai', 'lessons', 'encyclopedia', 'you']);

export function Library({ view }: { readonly view: LibraryView }) {
  const Page = PAGES[view];
  // What was pressed goes with the page, and the keyboard goes on at what it opened.
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) toBoard()?.focus({ preventScroll: true });
      });
    },
    [],
  );
  return WHOLE.has(view) ? (
    <Page />
  ) : (
    <div className="page">
      <Page />
    </div>
  );
}
