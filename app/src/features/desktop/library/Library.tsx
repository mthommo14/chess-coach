// The pages of the library, by their view. The board beside a page shows what the page has open.
import { useEffect, type ComponentType } from 'react';

import { backTo, lastWasKey, toBoard } from '../shell/Skips';
import type { LibraryView } from '../store/model';
import { activeThread, boardOf } from '../store/threads';
import { workspace } from '../store/workspace';
import { AiGames } from './AiGames';
import { titleIn, toTitle } from './arrive';
import { Encyclopedia } from './Encyclopedia';
import { Games } from './Games';
import { Lessons } from './Lessons';
import { Opening } from './Page';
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

/** The page that is open. The one before it is still folding back somewhere. */
const leafNow = () => document.querySelector('.leaf:not([data-left])');
/** The board on the table, under whatever page lies over it. */
const boardBelow = () => boardOf(activeThread(workspace.get())).id;
/** What had the focus before the first page was opened over the table, and which board lay there. */
let before: { readonly from: Element | null; readonly board: string } | null = null;
// Once the page is drawn, what had it can be gone.
workspace.subscribe(() => {
  if (workspace.get().library !== null) before ??= { from: globalThis.document?.activeElement ?? null, board: boardBelow() };
});

/** A page has gone, and what had the focus with it. Back at the same board that is where it was before. */
function goOn() {
  const goesOn = workspace.get().library !== null;
  const last = before;
  if (!goesOn) before = null;
  requestAnimationFrame(() => {
    if (document.activeElement !== document.body) return;
    if (goesOn) titleIn(leafNow() ?? document)?.focus({ preventScroll: true });
    else if (last?.board === boardBelow()) backTo(last.from);
    else toBoard()?.focus({ preventScroll: true });
  });
}

export function Library({ view }: { readonly view: LibraryView }) {
  const Page = PAGES[view];
  // The keyboard goes on at what was opened: to the page from whatever it came over, and from what was pressed on a page,
  // which goes with it, to a board or to another page.
  useEffect(() => {
    const [leaf, at] = [leafNow(), document.activeElement];
    // Whoever goes through the list looks at one page after the other from there, and the way back has its own place.
    const stays = at?.closest('.side, .leaf') || (!lastWasKey() && !at?.closest('#board'));
    const giveUp = leaf && !stays ? toTitle(leaf, leaf.querySelector('.scroll')) : null;
    return () => {
      giveUp?.();
      goOn();
    };
  }, []);
  return <Opening><Page /></Opening>;
}
