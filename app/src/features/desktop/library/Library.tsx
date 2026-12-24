// The pages of the library, by their view. The board beside a page shows what the page has open.
import { useEffect, type ComponentType } from 'react';

import { toBoard } from '../shell/Skips';
import type { LibraryView } from '../store/model';
import { workspace } from '../store/workspace';
import { AiGames } from './AiGames';
import { Encyclopedia } from './Encyclopedia';
import { Games } from './Games';
import { Lessons } from './Lessons';
import { Play } from './Play';
import { Progress } from './Progress';
import { Puzzles } from './Puzzles';
import { You } from './You';

const PAGES: Readonly<Record<LibraryView, ComponentType>> = {
  play: Play,
  games: Games,
  puzzles: Puzzles,
  lessons: Lessons,
  ai: AiGames,
  encyclopedia: Encyclopedia,
  progress: Progress,
  you: You,
};

export function Library({ view }: { readonly view: LibraryView }) {
  const Page = PAGES[view];
  // What was pressed goes with the page, and the keyboard goes on at what it opened: a board, or another page.
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const title = workspace.get().library ? document.querySelector<HTMLElement>('.page h1') : null;
        title?.setAttribute('tabindex', '-1');
        (title ?? toBoard())?.focus({ preventScroll: true });
      });
    },
    [],
  );
  return <Page />;
}
