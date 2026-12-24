// The pages of the library, by their view. The board beside a page shows what the page has open.
import { useEffect, type ComponentType } from 'react';

import { toBoard } from '../shell/Skips';
import type { LibraryView } from '../store/model';
import { workspace } from '../store/workspace';
import { AiGames } from './AiGames';
import { titleIn } from './arrive';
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
  // The keyboard goes on at what was opened: from a board to the page that came over it, and from what was pressed on a page,
  // which goes with it, to a board or to another page.
  useEffect(() => {
    // Not to the title, which can still be that of a page that is loading.
    if (document.activeElement?.closest('#board')) document.querySelector<HTMLElement>('.leaf .scroll')?.focus({ preventScroll: true });
    return () => {
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const leaf = workspace.get().library && document.querySelector('.leaf');
        (leaf ? titleIn(leaf) : toBoard())?.focus({ preventScroll: true });
      });
    };
  }, []);
  return <Page />;
}
