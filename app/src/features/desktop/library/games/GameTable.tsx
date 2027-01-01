// The table of games. It is as high as all of them, and only the rows in sight are drawn and asked for, so three thousand
// cost no more than thirty. One goes down it with the arrow keys, and the board beside it shows the row one is at.
import { memo, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type Ref } from 'react';

import type { GameRow, GameSort, Job } from '@/api/types';

import { gameTitle, playedAt } from '../../format';
import { AT_ONCE, pageKey, peekGamePage, useGamePage, type Asked } from '../../games';
import { Icon } from '../../Icon';
import { isGoing } from '../../jobs';
import { reload } from '../../resource';
import { Failed } from '../../ui';
import { OpeningName } from '../OpeningName';
import { isNarrow, RESULTS, ROW, ROW_OF_TWO, rowAfter, rowsInSight, scrolledTo } from './table';
import { Went } from './Went';
import { dayWord, endWords, jobWords } from './words';

// ---------- the rows that are here ----------

/** Nothing new is asked for while the table is still flying past. */
const FLYING_MS = 90;

/** Whether a value has stood for a moment. */
function useStill(value: string): boolean {
  const [still, setStill] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setStill(value), FLYING_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return still === value;
}

/** The games from one row to another. Those that are not here yet are null. */
function useGameRows(asked: Asked, from: number, to: number) {
  const first = Math.floor(from / AT_ONCE);
  const last = Math.floor(Math.max(0, to - 1) / AT_ONCE);
  const still = useStill(`${first} ${last}`);
  const page = (at: number) => (at <= last && (still || peekGamePage(asked, at)) ? at : null);
  // More than a hundred rows are never in sight.
  const [one, two, three] = [page(first), page(first + 1), page(first + 2)] as const;
  const found = [useGamePage(asked, one), useGamePage(asked, two), useGamePage(asked, three)];
  const failed = [one, two, three].find((_, index) => found[index]!.error && !found[index]!.data);
  return {
    gameAt: (index: number): GameRow | null => found[Math.floor(index / AT_ONCE) - first]?.data?.games[index % AT_ONCE] ?? null,
    error: found.find(({ error, data }) => error && !data)?.error ?? null,
    again: () => failed !== undefined && failed !== null && reload(pageKey(asked, failed)),
  };
}

// ---------- what is pointed at ----------

/** A pointer that only crosses a row does not show it. */
const REST_MS = 60;
/** While an arrow key is held down the board follows this often. */
const HELD_MS = 120;

/** `shown` is the game that is on the board. */
function usePointing(shown: string | null, gameAt: (index: number) => GameRow | null, onPoint: (game: GameRow, index: number) => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** When the board was last asked to follow. */
  const told = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const later = (index: number, wait: number) => {
    clearTimeout(timer.current);
    const game = gameAt(index);
    if (!game || game.id === shown) return;
    timer.current = setTimeout(() => {
      told.current = performance.now();
      onPoint(game, index);
    }, wait);
  };
  return {
    byPointer: (index: number) => later(index, REST_MS),
    byKey: (index: number) => later(index, Math.max(0, HELD_MS - (performance.now() - told.current))),
    leave: () => clearTimeout(timer.current),
  };
}

// ---------- the table ----------

const HEADS: readonly { readonly sort: GameSort | null; readonly name: string }[] = [
  { sort: 'opponent', name: 'Against' },
  { sort: 'opening', name: 'Opening' },
  { sort: null, name: 'How it went' },
  { sort: 'accuracy', name: 'Accuracy' },
  { sort: 'played', name: 'Played' },
];

/** Where the table was left, for the way back to it. */
export interface Place {
  /** How far the page was scrolled. */
  readonly top: number;
  readonly row: number;
}

export interface TableHandle {
  /** Puts the focus on the row one was at. */
  readonly enter: () => void;
}

/** Room under the row one goes down to, for the foot of the page. */
const FOOT = 28;

export function GameTable({ asked, order, total, old, shown, jobs, start, back = false, onSort, onPoint, onOpen, onLeft, handle }: {
  /** The list that is here. */
  readonly asked: Asked;
  /** The order that was chosen, which can be on its way. */
  readonly order: Pick<Asked, 'sort' | 'rising'>;
  readonly total: number;
  /** Another list is on its way. */
  readonly old: boolean;
  /** The game that is on the board. */
  readonly shown: string | null;
  readonly jobs: readonly Job[];
  readonly start: Place;
  /** Somebody comes back from the game that was opened there, and goes on with the keys from its row. */
  readonly back?: boolean;
  readonly onSort: (sort: GameSort) => void;
  readonly onPoint: (game: GameRow, index: number) => void;
  readonly onOpen: (game: GameRow) => void;
  readonly onLeft: (place: Place) => void;
  readonly handle: Ref<TableHandle>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState({ from: Math.max(0, start.row - 8), to: Math.min(total, start.row + 24), two: false });
  const [at, setAt] = useState(Math.min(start.row, total - 1));
  /** The focus goes to the row one is at as soon as it is drawn. */
  const [wanted, setWanted] = useState(back);
  const { gameAt, error, again } = useGameRows(asked, seen.from, seen.to);
  const row = seen.two ? ROW_OF_TWO : ROW;

  const point = usePointing(shown, gameAt, onPoint);
  // The keys were faster than the server: the row one is at is shown once it is here.
  const waited = gameAt(at);
  const arrived = useEffectEvent(() => {
    if (box.current!.contains(document.activeElement)) point.byKey(at);
  });
  useEffect(() => arrived(), [waited?.id]);

  const parts = () => {
    const scroll = box.current!.closest<HTMLElement>('.scroll')!;
    // The heads stay at the top, and the rows begin under them.
    const over = (box.current!.previousElementSibling?.getBoundingClientRect().bottom ?? 0) - scroll.getBoundingClientRect().top;
    return { scroll, top: scroll.getBoundingClientRect().top - box.current!.getBoundingClientRect().top, over: Math.max(0, over) };
  };
  const measure = () => {
    const { scroll, top } = parts();
    const two = isNarrow(box.current!.clientWidth);
    // The heads stay under what narrows the table, which has two lines where one is too short.
    const tools = box.current!.closest('.page')!.querySelector<HTMLElement>('.top')?.offsetHeight ?? 0;
    box.current!.parentElement!.style.setProperty('--under-tools', `${tools}px`);
    const { from, to } = rowsInSight(top, scroll.clientHeight, two ? ROW_OF_TWO : ROW, total);
    setSeen((now) => (now.from === from && now.to === to && now.two === two ? now : { from, to, two }));
  };
  const measured = useEffectEvent(measure);
  const leave = useEffectEvent((top: number) => onLeft({ top, row: at }));

  useLayoutEffect(() => {
    const { scroll } = parts();
    if (start.top > 0) scroll.scrollTop = start.top;
    const again = () => measured();
    again();
    scroll.addEventListener('scroll', again, { passive: true });
    const sizes = new ResizeObserver(again);
    sizes.observe(scroll);
    sizes.observe(box.current!);
    return () => {
      scroll.removeEventListener('scroll', again);
      sizes.disconnect();
      leave(scroll.scrollTop);
    };
    // Where it begins is only for the first time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Another list begins at its first row. The head of the page stays where it is.
  const first = useRef(asked);
  useLayoutEffect(() => {
    if (first.current !== asked) {
      first.current = asked;
      setAt(0);
      const { scroll, top, over } = parts();
      if (top > -over) scroll.scrollTop -= top + over;
    }
    measured();
  }, [asked, total]);

  const go = (to: number) => {
    const { scroll, top, over } = parts();
    const rows = scroll.scrollTop - top;
    // At the first row the head of the page is in sight again.
    scroll.scrollTop = to === 0 ? 0 : scrolledTo({ top: rows + to * row, height: row }, scroll.scrollTop, scroll.clientHeight, over, FOOT);
    setAt(to);
    setWanted(true);
    measure();
  };
  useLayoutEffect(() => {
    if (!wanted) return;
    const button = box.current!.querySelector<HTMLElement>(`[data-stop="${at}"]`);
    if (!button) return;
    setWanted(false);
    button.focus({ preventScroll: true });
  }, [wanted, at, seen]);
  /** To the row one was at, or to the first in sight when the wheel has gone on without it. */
  const enter = () => {
    const { scroll, top, over } = parts();
    const [highest, lowest] = [Math.ceil(Math.max(0, top + over) / row), Math.floor((top + scroll.clientHeight) / row) - 1];
    if (total > 0) go(at >= highest && at <= lowest ? at : Math.min(highest, total - 1));
  };
  useImperativeHandle(handle, () => ({ enter }));

  // From the title and from nothing at all, the arrow keys lead into the table.
  const enterByKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || total === 0) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const on = document.activeElement;
    if (on !== document.body && !on?.matches('h1, .scroll')) return;
    event.preventDefault();
    enter();
  });
  useEffect(() => {
    const listen = (event: globalThis.KeyboardEvent) => enterByKey(event);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);

  const indexOf = (target: EventTarget) => Number((target as Element).closest<HTMLElement>('[data-row]')?.dataset.row ?? -1);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const from = indexOf(event.target);
    const to = from < 0 ? null : rowAfter(event.key, from, total, Math.max(1, Math.floor(parts().scroll.clientHeight / row) - 3));
    if (to === null) return;
    event.preventDefault();
    event.stopPropagation();
    go(to);
  };
  const onFocus = (event: FocusEvent<HTMLElement>) => {
    const index = indexOf(event.target);
    if (index < 0) return;
    setAt(index);
    point.byKey(index);
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    // A finger that scrolls points at nothing, and neither does a mouse that lies still while the rows go past.
    const index = event.pointerType === 'touch' || (event.movementX === 0 && event.movementY === 0) ? -1 : indexOf(event.target);
    if (index >= 0) point.byPointer(index);
  };

  const { from, to } = seen;
  const drawn = Array.from({ length: Math.max(0, Math.min(to, total) - from) }, (_, index) => from + index);
  // The row that has the focus stays, wherever the wheel goes, so that the keys go on from it.
  if (at >= 0 && at < from) drawn.unshift(at);
  else if (at >= to && at < total) drawn.push(at);
  return (
    <div className={`games${seen.two ? ' two' : ''}${old ? ' old' : ''}`} role="table" aria-label="Games" aria-rowcount={total + 1} aria-busy={old || undefined}>
      <div className="heads" role="row" aria-rowindex={1}>
        <span role="columnheader"><span className="sr-only">Result</span></span>
        {HEADS.map(({ sort, name }) => {
          if (sort === null) return <span key={name} role="columnheader">{name}</span>;
          const on = order.sort === sort;
          return (
            <span key={name} role="columnheader" aria-sort={on ? (order.rising ? 'ascending' : 'descending') : undefined}>
              {/* On a narrow page nobody sees the heads. */}
              <button type="button" className={on ? 'on' : undefined} tabIndex={seen.two ? -1 : undefined} onClick={() => onSort(sort)}>
                {name}
                {on ? <Icon name={order.rising ? 'arrow-up' : 'arrow-down'} size={14} /> : null}
              </button>
            </span>
          );
        })}
      </div>
      <div ref={box} role="rowgroup" className="all" style={{ height: total * row }} onKeyDown={onKeyDown} onFocus={onFocus} onPointerMove={onPointerMove} onPointerLeave={point.leave}>
        {drawn.map((index) => {
          const game = gameAt(index);
          const job = game ? jobs.find((one) => one.game_id === game.id && isGoing(one) && !one.ready) : undefined;
          return <OneGame key={index} index={index} top={index * row} game={game} on={game !== null && game.id === shown} stop={index === at} doing={job ? jobWords(job) : null} onOpen={onOpen} />;
        })}
      </div>
      {error ? <Failed onRetry={again}>{error}</Failed> : null}
    </div>
  );
}

const OneGame = memo(function OneGame({ index, top, game, on, stop, doing, onOpen }: {
  readonly index: number;
  readonly top: number;
  /** Null while it is on its way. The keys go over it all the same. */
  readonly game: GameRow | null;
  readonly on: boolean;
  /** The Tab key comes in here. */
  readonly stop: boolean;
  /** What Stockfish is doing with it right now. */
  readonly doing: string | null;
  readonly onOpen: (game: GameRow) => void;
}) {
  const played = game && dayWord(playedAt(game), new Date());
  const accuracy = game?.accuracy == null ? null : Math.round(game.accuracy);
  const label = game ? [gameTitle(game), endWords(game), game.opening, game.analysed ? accuracy !== null && `accuracy ${accuracy}` : 'not looked at yet', played].filter(Boolean).join(', ') : 'This game is still loading';
  const { letter, word } = game ? RESULTS[game.outcome] : { letter: '', word: '' };
  const button = useRef<HTMLButtonElement>(null);
  /** The name of the opening lies over the button, and a press on it is one on the button. */
  const over = {
    onMouseDown: (event: MouseEvent) => {
      event.preventDefault();
      button.current!.focus({ preventScroll: true });
    },
    onClick: () => button.current!.click(),
  };
  return (
    <div className={`game${on ? ' on' : ''}${game ? '' : ' to-come'}`} role="row" aria-rowindex={index + 2} data-row={index} data-ahead={game ? `game:${game.id}` : undefined} style={{ transform: `translateY(${top}px)` }}>
      <span role="cell" className={`result ${game?.outcome ?? ''}`}>
        <span aria-hidden>{letter}</span>
        <span className="sr-only">{word}</span>
      </span>
      <span role="cell" className="against">
        <button ref={button} type="button" data-stop={index} tabIndex={stop ? 0 : -1} aria-label={label} aria-current={on || undefined} onClick={() => game && onOpen(game)}>
          <b className="clip">{game && (game.players ?? game.opponent)}</b>
          {game?.opponent_rating && !game.players ? <small>{game.opponent_rating}</small> : null}
        </button>
      </span>
      <span role="cell" className="opening" {...over}>{game?.opening ? <OpeningName>{game.opening}</OpeningName> : null}</span>
      <span role="cell" className="how">
        {doing ? <small className="clip">{doing}</small> : game?.graph ? <Went graph={game.graph} side={game.color} /> : <><i aria-hidden />{game && !game.analysed ? <span className="sr-only">Not looked at yet</span> : null}</>}
      </span>
      <span role="cell" className="accuracy">{accuracy}</span>
      <span role="cell" className="played">{played}</span>
    </div>
  );
});
