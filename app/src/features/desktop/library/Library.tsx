// The pages of the library, by their view. The board beside a page shows what the page has open.
import type { ComponentType } from 'react';

import type { LibraryView } from '../store/model';
import { AiGamesLibrary } from './AiGamesLibrary';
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
  ai: AiGamesLibrary,
  encyclopedia: EncyclopediaLibrary,
  progress: ProgressLibrary,
  you: You,
};

export function Library({ view }: { readonly view: LibraryView }) {
  const Page = PAGES[view];
  return (
    <div className="page">
      <Page />
    </div>
  );
}
