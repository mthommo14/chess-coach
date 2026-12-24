// What the first screen is made of: our own components, drawn once in the build by dev/first-screen.js, which has a stand-in
// for a window and takes away what nobody sees. Nothing of it is ever part of the app itself.
import type { ReactNode, Ref } from 'react';

import { SignIn } from '@/features/signin/SignIn';
import { openingOf } from '@/features/signin/today';

import { DeskBoard } from '../board/DeskBoard';
import { hasSides } from '../board/sides';
import type { Hold, Thing } from '../geometry';
import { First } from '../shell/First';
import { leafRef } from '../shell/fold/fold';
import { BAR } from '../shell/fold/measure';
import { thing } from '../shell/table/things';
import { Tongue } from '../shell/table/Tongue';
import { Workspace } from '../shell/Workspace';
import { LIBRARIES } from '../store/persist';
import { boardOnShow, openLibrary } from '../store/threads';
import { workspace } from '../store/workspace';
import { noteOf } from './keep';

/** A window of each kind. What is drawn is laid out anew for the real one, so any of its kind will do. */
export const WINDOWS: Readonly<Record<Hold, readonly [width: number, height: number]>> = { table: [1440, 900], phone: [390, 844], side: [844, 390] };

const THINGS: readonly Thing[] = ['board', 'beside', 'pill', 'leaf', 'talk', 'score', 'list', 'tongueTalk', 'tongueScore'];

/** Which thing of the table an element is, by what it is given as its `ref`. */
export function thingOf(ref: unknown): Thing | null {
  if (ref === leafRef) return 'leaf';
  return THINGS.find((name) => thing(name) === (ref as Ref<HTMLElement>)) ?? null;
}

const noMove = () => undefined;

export interface Scenes {
  /** The app as it begins for somebody of whom nothing is kept, and on a page of the library. */
  readonly app: () => ReactNode;
  readonly page: () => ReactNode;
  /**
   * What looks out from the edges where a sheet was put away, and a board with each mark on it that a position can have. Only
   * the marks are taken from that one, and the position is never seen.
   */
  readonly rest: () => ReactNode;
  readonly first: () => ReactNode;
  readonly signIn: () => ReactNode;
}

const SIDES = ['l', 'r'] as const;

export const SCENES: Scenes = {
  app: () => <Workspace />,
  page() {
    workspace.update((space) => openLibrary(space, 'games'));
    return <Workspace />;
  },
  rest: () => (
    <>
      {SIDES.flatMap((side) => [<Tongue key={`t${side}`} of="talk" side={side} />, <Tongue key={`s${side}`} of="score" side={side} />])}
      <DeskBoard fen="4k3/8/8/8/7q/8/8/4K3 w - - 0 1" orientation="white" size={400} lastMove={{ from: 'd8', to: 'h4' }} interactive={false} onMove={noMove} />
    </>
  ),
  first: () => <First others={[]} />,
  signIn: () => <SignIn />,
};

/** The openings of the sign-in page, by the number of the day. */
function openings() {
  const all: { readonly name: string; readonly fen: string; readonly last: readonly [string, string] }[] = [];
  for (let day = 1; ; day += 1) {
    const { name, fen, last } = openingOf(new Date(1970, 0, day, 12));
    if (all[0]?.name === name) return all;
    all.push({ name, fen, last: [last.from, last.to] });
  }
}

/** What draw.ts is told besides the frames: how the app begins, the pages it has, and the least length of the bar. */
export function told() {
  const begun = noteOf(workspace.get(), 'phone', { names: hasSides(boardOnShow(workspace.get())) }, [true], { path: '/', sum: '' });
  // Its number is another one in every build, and the page is to be the same where nothing has changed.
  return { note: { ...begun, thread: '' }, views: LIBRARIES, openings: openings(), bar: BAR };
}
