// The pages of the library, by their view. The board beside a page shows what the page has open.
import type { ComponentType } from 'react';

import type { LibraryView } from '../store/model';
import { AiGames } from './AiGames';
import { EncyclopediaLibrary } from './EncyclopediaLibrary';
import { GamesLibrary } from './GamesLibrary';
import { OpeningsLibrary } from './OpeningsLibrary';
import { ProgressLibrary } from './ProgressLibrary';
import { SetsLibrary } from './SetsLibrary';
import { You } from './You';

const PAGES: Readonly<Record<LibraryView, ComponentType>> = {
  games: GamesLibrary,
  puzzles: SetsLibrary,
  lessons: OpeningsLibrary,
  ai: AiGames,
  encyclopedia: EncyclopediaLibrary,
  progress: ProgressLibrary,
  you: You,
};

/** Those that are made of `Page`, which has its own room around it. The others get it here until they are, and then this goes. */
const WHOLE: ReadonlySet<LibraryView> = new Set(['ai']);

export function Library({ view }: { readonly view: LibraryView }) {
  const Page = PAGES[view];
  return WHOLE.has(view) ? (
    <Page />
  ) : (
    <div className="page">
      <Page />
    </div>
  );
}
