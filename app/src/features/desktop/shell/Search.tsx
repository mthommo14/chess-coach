// The search over everything: what this browser knows is given to it, and the server is asked for the rest.
import { api } from '@/api/client';
import { useSite } from '@/api/site';
import type { Move } from '@/api/types';

import { useAppearance, wornColor } from '../appearance';
import { ask, flip, newThread, openGame, openLesson, openSet, openThread, openWalk, playStockfish, teach, visit } from '../drive/actions';
import { useLessons, usePlayer, useRows, useSets, useWalks } from '../drive/data';
import { refreshGames } from '../games';
import { fenAt, lineFrom } from '../store/line';
import { other, START_FEN, turnOf, type LibraryView } from '../store/model';
import { lead, type Ways } from './lead';
import { SearchBox, type FromServer } from './SearchBox';

const MOST_GAMES = 6;
/** Days of games a look for new ones goes back over. */
const DAYS = 7;

/** What one part of the server finds is worth showing without the other. */
const orNull = <T,>(asked: Promise<T>): Promise<T | null> => asked.catch(() => null);

async function askServer(words: string, signal: AbortSignal): Promise<FromServer> {
  const [games, found] = await Promise.all([orNull(api.games({ q: words, speed: 'all', limit: MOST_GAMES }, signal)), orNull(api.searchEncyclopedia(words, signal))]);
  return { games: games?.games ?? [], found };
}

/** An opening belongs to the side that made its last move, and that is the side the player takes. */
function playOpening(moves: readonly Move[], title: string) {
  const line = lineFrom(START_FEN, moves, 'engine');
  const fen = fenAt({ ...line, cursor: line.moves.length });
  playStockfish({ fen, color: other(turnOf(fen)), title });
}

const WAYS: Omit<Ways, 'paste'> = {
  newThread,
  flip,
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
  const known = { threads, places, sets: useSets().data ?? [], lessons: useLessons().data ?? [], walks: useWalks().data ?? [], fetches: !hosted && Boolean(player?.username) };
  return <SearchBox known={known} ask={askServer} onGo={(goal) => lead(goal, { ...WAYS, paste: onPaste })} onClose={onClose} />;
}
