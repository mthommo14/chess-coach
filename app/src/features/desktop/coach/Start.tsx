// A new thread: what is so today, and a few things that start with one press. The page stands at once, and what the server
// still has to say comes into the places that are kept for it.
import { useEffect, useState } from 'react';

import { api } from '@/api/client';

import { openGame, openWalk, playStockfish, write } from '../drive/actions';
import { useBrilliant, usePath, useStrength, useTraining, useWalks } from '../drive/data';
import { begin } from '../drive/path';
import { useGames } from '../games';
import { Icon } from '../Icon';
import { useSetMaker } from '../library/practise';
import { Page } from '../library/Page';
import type { Resource } from '../resource';
import type { ThreadColor } from '../threads';
import { useWorkspace } from '../store/workspace';
import { Dots, Mini, Notice, Skeleton, useStops } from '../ui';
import { useNumberKeys } from './numberKeys';
import { backToText } from './TextBox';
import { seenGames, waysOf, type Maybe, type Way } from './ways';

/** What is not known by then is left out: nobody waits for a list of things to do. */
const LATE_MS = 6000;

/** What the last visit left counts as known, so the ways stand at once. What changed since comes with the next new thread. */
const known = <T, Part>({ data, loading, kept }: Resource<T>, part: (data: T) => Part): Maybe<Part> => (loading && !kept ? undefined : data === null ? null : part(data));

/**
 * The ways to begin. Once all of them are known they stay as they are for as long as the page is on show. What could not be
 * read is asked for again when the server is back, and has its place then.
 */
function useWays(): readonly (Way | undefined)[] {
  const space = useWorkspace();
  const read = { walks: useWalks(), games: useGames(), due: useTraining(), path: usePath(), today: useBrilliant(), strength: useStrength() };
  const failed = Object.values(read).some(({ error, missing }) => error !== null && !missing);
  const facts = {
    walks: known(read.walks, (walks) => walks),
    games: known(read.games, ({ games }) => games),
    due: known(read.due, ({ again }) => again.due),
    path: known(read.path, (path) => path),
    today: known(read.today, ({ today }) => today),
    strength: known(read.strength, (strength) => strength),
  };
  const [late, setLate] = useState(false);
  const [kept, setKept] = useState<readonly Way[] | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LATE_MS);
    return () => clearTimeout(timer);
  }, []);
  if (kept) return kept;
  const { walks, games, due, path, today, strength } = facts;
  const ways = waysOf(late ? { walks: walks ?? null, games: games ?? null, due: due ?? null, path: path ?? null, today: today ?? null, strength: strength ?? null } : facts, seenGames(space));
  const all = ways.filter((way) => way !== undefined);
  if (all.length === ways.length && !failed) setKept(all);
  return ways;
}

export function Start({ color }: { readonly color: ThreadColor }) {
  const ways = useWays();
  const { making, error, make, open } = useSetMaker();
  const { list, stop } = useStops(ways.length);
  const go = ({ begin: what, title }: Way) => {
    switch (what.kind) {
      case 'walk': return openWalk(what.id, what.title);
      case 'game': return openGame(what.game);
      case 'puzzles': return void make(title, what.request);
      case 'path': return begin(what.what, (request) => void make(title, request));
      case 'today': return void open(title, api.startBrilliantToday);
      case 'play': return playStockfish();
    }
  };
  const press = (index: number, typed = false) => {
    const way = ways[index];
    if (!way || making !== null) return;
    if (typed) write('');
    go(way);
    backToText();
  };
  const aimed = useNumberKeys(ways.map((way) => way?.title ?? ''), press);
  return (
    <Page lead="Where shall we start?" about={<span className="why">{ways[0]?.says}</span>}>
      <div className="rows ways" role="group" aria-label="Ways to begin" data-waits {...list}>
        {ways.map((way, index) =>
          way ? (
            <button key={index} type="button" className={`row${aimed === index ? ' on' : ''}`} data-thread={color} aria-busy={making === way.title || undefined} onClick={() => press(index)} {...stop(index)}>
              {way.fen ? <Mini fen={way.fen} flip={way.flip} /> : <Icon name="puzzle" size={18} />}
              <span className="grow">
                <b className="clip">{way.title}</b>
                <small className="clip">{way.detail}</small>
              </span>
              <span className="end">{making === way.title ? <Dots /> : <kbd aria-hidden>{index + 1}</kbd>}</span>
            </button>
          ) : (
            <Skeleton key={index} rows={1} label="Looking for something for you" />
          ),
        )}
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </Page>
  );
}
