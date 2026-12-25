// The menu of the pill with what it knows: the places, and the search over everything. What this browser knows is given to
// it, and the server is asked for the rest.
import { useEffect, useRef } from 'react';

import { api } from '@/api/client';
import { useSite } from '@/api/site';
import type { Move } from '@/api/types';

import { AHEAD_MS } from '../ahead';
import { setAppearance, useAppearance, wornColor } from '../appearance';
import { glimpse } from '../board/glimpse';
import { focusBoard, newGame, newGameForTwo, setUp } from '../board/play/open';
import { ask, flip, newThread, openGame, openLesson, openSet, openThread, openWalk, playStockfish, visit } from '../drive/actions';
import { readAhead, useEncyclopedia, useLessons, usePlayer, useRows, useSets, useWalks } from '../drive/data';
import { openWhenMade } from '../drive/sets';
import { messageOf } from '../drive/walks';
import { refreshGames, useGames } from '../games';
import { teachPress } from '../library/teach';
import { useScheme } from '../scheme';
import { endFen, lineFrom } from '../store/line';
import { other, START_FEN, turnOf, type LibraryView } from '../store/model';
import { usePick } from '../store/pick';
import { useBoard, workspace } from '../store/workspace';
import { copyGame, copyPosition, savePicture } from '../take/away';
import { hasGame } from '../take/take';
import { showToast } from '../toast';
import { Foot, Picture } from './AtRest';
import { back } from './boards/back';
import { endOf, openingName, type Found, type Goal } from './find';
import { menu } from './fold/menu';
import { aheadOf, lead, type Ways } from './lead';
import { SearchBox, type Searches } from './SearchBox';
import { lastWasKey } from './Skips';
import { atOnce } from './table/pace';

/** Two are listed at first, and these are there when more are asked for. */
const MOST_GAMES = 12;
/** Days of games a look for new ones goes back over. */
const DAYS = 7;

const SEARCHES: Searches = {
  games: async (words, signal) => (await api.games({ q: words, speed: 'all', limit: MOST_GAMES }, signal)).games,
  library: api.searchEncyclopedia,
};

/** An opening belongs to the side that made its last move, and that is the side the player takes. */
function playOpening(moves: readonly Move[], title: string) {
  const fen = endFen(lineFrom(START_FEN, moves, 'engine'));
  playStockfish({ fen, color: other(turnOf(fen)), title });
}

/** So many as a set has that is made on the page of puzzles. */
const PUZZLES = 10;

const practise = (theme: string) =>
  openWhenMade(() => api.makeTrainingSet({ count: PUZZLES, source: 'mix', theme }), openSet).catch((error: unknown) => showToast(messageOf(error), { tone: 'error' }));

const WAYS: Omit<Ways, 'paste'> = {
  newThread,
  newGame: () => newGame(),
  newGameForTwo,
  against: (color) => {
    playStockfish({ color });
    focusBoard();
  },
  setUp,
  flip,
  copyGame,
  copyPosition,
  savePicture: () => void savePicture(),
  keys: () => menu.open('keys'),
  theme: (theme) => setAppearance({ theme }),
  sounds: (sounds) => setAppearance({ sounds }),
  engine: (engine) => setAppearance({ engine }),
  practise: (theme) => void practise(theme),
  refresh: () => void refreshGames(DAYS),
  visit,
  openThread,
  play: playOpening,
  ask,
  openGame,
  openSet,
  openLesson,
  openWalk,
};

/** These leave whoever looks at all the boards there. The rest leads to the table, also to the thread that is open already. */
const STAYS: readonly Goal['do'][] = ['turn', 'paste', 'refresh', 'copyGame', 'copyPosition', 'picture', 'keys', 'theme', 'sounds', 'engine'];

/**
 * Closes the menu, and then does what was chosen in it. Whoever has opened a page goes on in that: with a key at its title
 * (library/Library.tsx), and after a press the keys scroll it.
 */
function go(what: () => void) {
  glimpse.end();
  menu.leave();
  const from = workspace.get().library;
  what();
  const to = workspace.get().library;
  if (to !== null && to !== from && !lastWasKey()) requestAnimationFrame(() => document.querySelector<HTMLElement>('.leaf:not([data-left]) .scroll')?.focus({ preventScroll: true }));
}

/** How a lesson should go is asked at its row, and the menu stays with it until that is chosen. */
function learn(opening: Extract<Goal, { readonly do: 'teach' }>['opening'], at: Element) {
  const { fen, flip } = endOf(opening);
  const about = { fen, orientation: flip ? 'black' : 'white' } as const;
  teachPress({ opening: opening.name }, openingName(opening.name).short, about, (begin) => {
    if (lastWasKey()) atOnce();
    go(() => {
      begin();
      back.close();
    });
  }).run(at);
}

/** Reads what a row leads to, and has the board show it for as long as it is meant. */
function useMeant(shows: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    // It is drawn until it has folded back, and the board does not wait for that.
    const quit = menu.subscribe(() => menu.now() ?? glimpse.end());
    return () => {
      quit();
      clearTimeout(timer.current);
      glimpse.end();
    };
  }, []);
  return (row: Found | null, byKey: boolean) => {
    clearTimeout(timer.current);
    const ahead = row && row.goal.do !== 'more' ? aheadOf(row.goal) : null;
    if (ahead) timer.current = setTimeout(() => readAhead(ahead), AHEAD_MS);
    if (shows && row?.fen) glimpse.inList({ fen: row.fen, last: null }, byKey);
    else glimpse.off();
  };
}

/** Mounted while it is open. */
export function Search({ places, typing, touch, onPaste, onHome, onBoards }: {
  readonly places: readonly { readonly view: LibraryView; readonly label: string }[];
  /** The cursor stands in the field from the beginning. */
  readonly typing: boolean;
  /** On a phone the menu lies over the board, and nobody sees what that shows. */
  readonly touch: boolean;
  readonly onPaste: () => void;
  readonly onHome: () => void;
  readonly onBoards: () => void;
}) {
  const look = useAppearance();
  const here = usePick((space) => space.library);
  const meant = useMeant(!touch);
  const { hosted } = useSite();
  const { data: player } = usePlayer();
  const threads = useRows().map(({ mini, ...row }) => ({ ...row, color: wornColor(look, row.color), fen: mini.fen, flip: mini.orientation === 'black' }));
  const known = {
    threads,
    places,
    sets: useSets().data ?? [],
    lessons: useLessons().data ?? [],
    walks: useWalks().data ?? [],
    notes: useEncyclopedia().data?.topics.flatMap(({ notes }) => notes) ?? [],
    last: useGames().data?.games.find(({ yours }) => yours) ?? null,
    fetches: !hosted && Boolean(player?.username),
    dark: useScheme() === 'dark',
    sounds: look.sounds,
    engine: look.engine,
    game: hasGame(useBoard()),
    touch,
  };
  // What was chosen with a key is there at once.
  const onGo = (goal: Goal, byKey: boolean, at?: Element) => {
    if (goal.do === 'teach') return void (at && learn(goal.opening, at));
    if (byKey) atOnce();
    go(() => {
      lead(goal, { ...WAYS, paste: onPaste });
      if (!STAYS.includes(goal.do)) back.close();
    });
  };
  const foot = <Foot here={here} touch={touch} onGo={go} onHome={onHome} onBoards={onBoards} onYou={() => visit('you')} />;
  return <SearchBox known={known} searches={SEARCHES} typing={typing} rest={{ here, picture: (goes) => <Picture goes={goes} />, foot }} onMean={meant} onGo={onGo} />;
}
