// A new thread: where the player stopped, with one press to go on, what else is open, and what is worth doing today. The
// page stands at once, and what the server still has to say comes into the places that are kept for it.
import { useEffect, useState, type ReactNode } from 'react';

import { api } from '@/api/client';

import { openGame, openThread, openWalk, playStockfish, write } from '../drive/actions';
import { useBrilliant, usePath, useStrength, useTraining, useWalks } from '../drive/data';
import { begin } from '../drive/path';
import { useGames } from '../games';
import { Icon } from '../Icon';
import { useSetMaker } from '../library/practise';
import { useAppearance, wornColor } from '../appearance';
import type { Resource } from '../resource';
import type { ThreadColor } from '../threads';
import { usePickSame } from '../store/pick';
import { workspace } from '../store/workspace';
import { Btn, Dots, Notice, Skeleton, SmallBoard, useStops } from '../ui';
import { useNumberKeys } from './numberKeys';
import { stoppedOf } from './stopped';
import { backToText } from './TextBox';
import { openingOf, seenIn, waysOf, type Maybe, type Way } from './ways';

/** What is not known by then is left out: nobody waits for a list of things to do. */
const LATE_MS = 6000;
/** The board of the first, on which the player's own set of pieces is drawn. */
const FIRST_BOARD = 128;

/** What the last visit left counts as known, so the ways stand at once. What changed since comes with the next new thread. */
const known = <T, Part>({ data, loading, kept }: Resource<T>, part: (data: T) => Part): Maybe<Part> => (loading && !kept ? undefined : data === null ? null : part(data));

/**
 * What is worth doing. Once all of it is known it stays as it is for as long as the page is on show. What could not be
 * read is asked for again when the server is back, and has its place then.
 */
function useWays(): readonly (Way | undefined)[] {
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
  const ways = waysOf(late ? { walks: walks ?? null, games: games ?? null, due: due ?? null, path: path ?? null, today: today ?? null, strength: strength ?? null } : facts, seenIn(workspace.get()));
  const all = ways.filter((way) => way !== undefined);
  if (all.length === ways.length && !failed) setKept(all);
  return ways;
}

/** `color` is the wood of this thread, which is what anything begun from here gets. */
export function Start({ color }: { readonly color: ThreadColor }) {
  const look = useAppearance();
  const { first, open, today } = openingOf(usePickSame((space) => stoppedOf(space)), useWays());
  const rows = [...open, ...today];
  const { making, error, make, open: openMade } = useSetMaker();
  const { list, stop } = useStops(rows.length);
  const wood = (way: Way) => (way.color ? wornColor(look, way.color) : color);
  const go = (way: Way | undefined) => {
    if (!way || making !== null) return;
    const { begin: what, title } = way;
    switch (what.kind) {
      case 'thread': openThread(what.id); break;
      case 'walk': openWalk(what.id, what.title); break;
      case 'game': openGame(what.game); break;
      case 'puzzles': void make(title, what.request); break;
      case 'path': begin(what.what, (request) => void make(title, request)); break;
      case 'today': void openMade(title, api.startBrilliantToday); break;
      case 'play': playStockfish(); break;
    }
    backToText();
  };
  const aimed = useNumberKeys(rows.map((way) => way?.title ?? ''), (index, typed) => {
    if (typed) write('');
    go(rows[index]);
  });
  const row = (way: Way | undefined, index: number): ReactNode =>
    way ? (
      <button key={index} type="button" className={`row${aimed === index ? ' on' : ''}`} data-thread={wood(way)} data-ahead={way.begin.kind === 'thread' ? `thread:${way.begin.id}` : undefined} aria-busy={making === way.title || undefined} onClick={() => go(way)} {...stop(index)}>
        {way.fen ? <SmallBoard size={56}fen={way.fen} flip={way.flip} /> : <span className="no-board"><Icon name="puzzle" size={20} /></span>}
        <span className="grow">
          <b className="clip">{way.title}</b>
          <small className="clip">{way.detail}</small>
        </span>
        <span className="end">{making === way.title ? <Dots /> : <kbd aria-hidden>{index + 1}</kbd>}</span>
      </button>
    ) : (
      <Skeleton key={index} rows={1} label="Looking for something for you" />
    );
  return (
    <div className="page start" {...list}>
      {first ? <First way={first} wood={wood(first)} busy={making === first.title} onGo={() => go(first)} /> : <div className="first-way"><Skeleton lines={3} label="Looking where we stopped" /></div>}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {open.length > 0 ? (
        <section className="ways" aria-label="Also open">
          <h2>Also open</h2>
          <div className="rows">{open.map(row)}</div>
        </section>
      ) : null}
      {today.length > 0 ? (
        <section className="ways" aria-label="Worth doing today">
          <h2>Worth doing today</h2>
          <div className="rows">{today.map((way, index) => row(way, open.length + index))}</div>
        </section>
      ) : null}
    </div>
  );
}

/** Its board can be pressed as well as its button, and for the keyboard there is the button. */
function First({ way, wood, busy, onGo }: { readonly way: Way; readonly wood: ThreadColor; readonly busy: boolean; readonly onGo: () => void }) {
  return (
    <div className="first-way" data-thread={wood}>
      {way.fen ? (
        <button type="button" className="its-board" tabIndex={-1} aria-hidden onClick={onGo}>
          <SmallBoard size={FIRST_BOARD} fen={way.fen} flip={way.flip} />
        </button>
      ) : null}
      <div>
        <h1 className="lead">{way.lead}</h1>
        <p>{way.says}</p>
        <Btn look="ink" busy={busy} hotkey="Enter" data-goes-on onClick={onGo}>{way.act}</Btn>
      </div>
    </div>
  );
}
