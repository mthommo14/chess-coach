// The search over everything: what this browser knows is given to it, and the server is asked for the rest.
import { api } from '@/api/client';
import { useSite } from '@/api/site';
import type { Move } from '@/api/types';

import { setAppearance, useAppearance, wornColor } from '../appearance';
import { focusBoard, newGame, newGameForTwo, setUp } from '../board/play/open';
import { ask, flip, newThread, openGame, openLesson, openSet, openThread, openWalk, playStockfish, teach, visit } from '../drive/actions';
import { useEncyclopedia, useLessons, usePlayer, useRows, useSets, useWalks } from '../drive/data';
import { messageOf } from '../drive/walks';
import { refreshGames, useGames } from '../games';
import { invalidate } from '../resource';
import { useScheme } from '../scheme';
import { fenAt, lineFrom } from '../store/line';
import { other, START_FEN, turnOf, type LibraryView } from '../store/model';
import { useBoard } from '../store/workspace';
import { copyGame, copyPosition, savePicture } from '../take/away';
import { hasGame } from '../take/take';
import { showToast } from '../toast';
import { lead, type Ways } from './lead';
import { SearchBox, type Searches } from './SearchBox';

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
  const line = lineFrom(START_FEN, moves, 'engine');
  const fen = fenAt({ ...line, cursor: line.moves.length });
  playStockfish({ fen, color: other(turnOf(fen)), title });
}

/** So many as a set has that is made on the page of puzzles. */
const PUZZLES = 10;

async function practise(theme: string) {
  try {
    const set = await api.makeTrainingSet({ count: PUZZLES, source: 'mix', theme });
    invalidate('sets');
    openSet(set);
  } catch (error) {
    showToast(messageOf(error), { tone: 'error' });
  }
}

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
  theme: (theme) => setAppearance({ theme }),
  sounds: (sounds) => setAppearance({ sounds }),
  practise: (theme) => void practise(theme),
  refresh: () => void refreshGames(DAYS),
  visit,
  openThread,
  teach: (opening, title) => teach({ opening }, title),
  play: playOpening,
  ask,
  openGame,
  openSet,
  openLesson,
  openWalk,
};

/** Mounted while it is open. */
export function Search({ places, onPaste, onClose }: {
  readonly places: readonly { readonly view: LibraryView; readonly label: string }[];
  readonly onPaste: () => void;
  readonly onClose: () => void;
}) {
  const look = useAppearance();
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
    game: hasGame(useBoard()),
  };
  return <SearchBox known={known} searches={SEARCHES} onGo={(goal) => lead(goal, { ...WAYS, paste: onPaste })} onClose={onClose} />;
}
