// One step back from the table: every board of every thread, the open one at the head. A press brings a board forward, what is
// typed looks for one, and the arrow keys go from one to the next. all.ts says where each of them lies, and only what is in
// sight is drawn.
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as KeyPress, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import type { Frame, Hold, Rect } from '../../geometry';
import { Icon } from '../../Icon';
import { SmallBoard } from '../../Mini';
import type { HungBoard, HungThread } from '../../store/hanging';
import { canUndo, hideToast, pressToast, toastNow } from '../../toast';
import { Menu, type MenuHandle, type MenuItem } from '../../ui';
import { menu } from '../fold/menu';
import { isComposing } from '../keymap';
import { Rename } from '../Rename';
import { CALLS } from '../Side';
import { toBoard } from '../Skips';
import { isStill, LAY_MS } from '../table/pace';
import { lookFor, spreadOf, stepTo, type Spot } from './all';
import { back, type BackNow } from './back';
import { Calls, ON_TABLE, wordsOf } from './Face';
import { fieldOfBoards } from './FindBoard';
import { cards, rectOf } from './forward';

/** What can be done with the threads and their boards here. */
export interface AllEdit {
  readonly onOpen: (thread: string, board: string) => void;
  /** Lays a board of the open thread beside the one on the table. Left out where there is no room for two. */
  readonly onBeside?: (board: string) => void;
  readonly onRenameBoard: (board: string, name: string) => void;
  readonly onClose: (board: string) => void;
  readonly onRenameThread: (thread: string, name: string) => void;
  readonly onDelete: (thread: string) => void;
}

/** So far over and under the window something is drawn already, and it is looked at again after so much of the way. */
const REACH = 480;
const STEP = 160;

const at = ({ x, y }: { readonly x: number; readonly y: number }) => `translate(${x}px, ${y}px)`;

/** What is still going away stays as it was. */
function useLast<T>(value: T, leaving: boolean): T {
  const [last, setLast] = useState(value);
  if (!leaving && last !== value) setLast(value);
  return leaving ? last : value;
}

export function AllBoards({ now, leaving, typed, frame, hold, threads: live, active, beside, of }: {
  readonly now: BackNow;
  /** A board has come forward, and the rest of this goes. */
  readonly leaving: boolean;
  readonly typed: string;
  readonly frame: Frame;
  readonly hold: Hold;
  /** The open one first. */
  readonly threads: readonly HungThread[];
  /** The board on show, and the other one on the table where two lie there. */
  readonly active: string;
  readonly beside: string | null;
  readonly of: AllEdit;
}) {
  const area = useRef<HTMLDivElement>(null);
  // Another thread is the first as soon as it has come forward.
  const threads = useLast(live, leaving);
  const { found, meant } = lookFor(threads, typed);
  const large = typed.trim() === '' ? (threads[0]?.id ?? null) : null;
  const { groups, spots, height } = spreadOf({ frame, hold, threads: found, large });

  const [down, setDown] = useState(now.down);
  const inSight = (y: number, h: number) => y + h > down - REACH && y < down + frame.height + REACH;

  /** The one that the keyboard is at. While something is looked for it is what fits best. */
  const [last, setLast] = useState({ id: active, typed: '' });
  const has = (id: string | null): id is string => spots.some((spot) => spot.id === id);
  const stop = last.typed === typed && has(last.id) ? last.id : has(meant) ? meant : has(active) ? active : (spots[0]?.id ?? null);

  const [renaming, setRenaming] = useState<{ readonly thread: string; readonly board: string | null } | null>(null);
  /** The keyboard was at something that is gone or was a field for a while: the number of its place. */
  const refocus = useRef<number | null>(null);
  /** After one is gone the others close up. While somebody types they are where they are at once. */
  const [closesUp, setClosesUp] = useState(false);

  const buttonOf = (id: string) => area.current!.querySelector<HTMLElement>(`[data-spot="${CSS.escape(id)}"]`);
  const goTo = (id: string) => {
    flushSync(() => setLast({ id, typed }));
    const button = buttonOf(id);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: 'nearest' });
  };

  // Each comes from where it was seen on the table or at its edge, and what nobody saw comes softly.
  useLayoutEffect(() => {
    const box = area.current!;
    box.scrollTop = now.down;
    const soft = (node: Element, from: number, to = 1) => {
      if (!isStill()) node.animate?.([{ opacity: 0 }, { opacity: 0, offset: from }, { opacity: 1, offset: to }, { opacity: 1 }], LAY_MS);
    };
    for (const spot of spots) {
      const node = cards.node(spot.id);
      if (!node || !box.contains(node)) continue;
      // The board itself is on its way here from the table, and until it comes there is no ring of the keyboard round its
      // place either. This one is there before that begins to go (`all.css`), or the table would be seen through both.
      if (spot.id === active || spot.id === beside) soft(node, 0.45, 0.55);
      else if (!cards.spread(spot.id, spot, now.down)) soft(node, 0.3);
    }
    for (const head of box.querySelectorAll('.thread-head')) soft(head, 0.3);
    buttonOf(active)?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it opens
  }, []);
  // What lies on the table or hangs at its edge now is seen there, and all the rest fades where it is.
  useLayoutEffect(() => {
    if (!leaving) return;
    for (const node of area.current!.querySelectorAll<HTMLElement>('[data-spot]')) {
      const id = node.dataset.spot!;
      if (cards.hangs(id) || id === active || id === beside) node.parentElement!.style.visibility = 'hidden';
    }
  }, [leaving, active, beside]);
  useLayoutEffect(() => {
    if (refocus.current === null || renaming) return;
    const next = spots[Math.min(refocus.current, spots.length - 1)];
    refocus.current = null;
    if (next) buttonOf(next.id)?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (!closesUp) return undefined;
    const timer = setTimeout(() => setClosesUp(false), LAY_MS);
    return () => clearTimeout(timer);
  }, [closesUp]);

  const open = (spot: Spot) => {
    const node = cards.node(spot.id);
    const seen = node && rectOf(node);
    flushSync(() => {
      cards.leave();
      of.onOpen(spot.thread, spot.id);
      if (seen) cards.comesFrom(seen);
      back.close();
    });
    toBoard()?.focus({ preventScroll: true });
  };
  const layBeside = (board: string) => {
    flushSync(() => {
      cards.leave();
      of.onBeside?.(board);
      back.close();
    });
    toBoard()?.focus({ preventScroll: true });
  };
  const without = (id: string, how: () => void) => {
    refocus.current = spots.findIndex((spot) => spot.id === id);
    setClosesUp(true);
    how();
  };
  const renamed = (name: string | null, byKey: boolean) => {
    const { thread, board } = renaming!;
    if (name !== null && board === null) of.onRenameThread(thread, name);
    if (name !== null && board !== null) of.onRenameBoard(board, name);
    if (byKey) refocus.current = spots.findIndex(({ id }) => id === stop);
    setRenaming(null);
  };

  const handle = useRef<MenuHandle>(null);
  const [target, setTarget] = useState<Spot | null>(null);
  const more = (spot: Spot, where: Parameters<MenuHandle['open']>[0]) => {
    setTarget(spot);
    setLast({ id: spot.id, typed });
    handle.current?.open(where);
  };
  const hasMore = (spot: Spot) => spots.some(({ id, thread }) => thread === spot.thread && id !== spot.id);
  const many = target !== null && hasMore(target);
  const items: readonly MenuItem[] = target === null ? [] : [
    { id: 'open', label: 'Open', hotkey: 'Enter', run: () => open(target) },
    ...(of.onBeside && target.thread === threads[0]?.id && target.id !== active && target.id !== beside ? [{ id: 'beside', label: 'Put it beside', run: () => layBeside(target.id) }] : []),
    ...(many
      ? [
          { id: 'rename-board', label: 'Rename this board', hotkey: 'F2', run: () => setRenaming({ thread: target.thread, board: target.id }) },
          { id: 'close', label: 'Close this board', hotkey: 'Del', run: () => without(target.id, () => of.onClose(target.id)) },
        ]
      : []),
    { id: 'rename', head: many ? 'The whole thread' : undefined, label: 'Rename', hotkey: many ? undefined : 'F2', run: () => setRenaming({ thread: target.thread, board: null }) },
    { id: 'delete', label: 'Delete', hotkey: many ? undefined : 'Del', run: () => without(target.id, () => of.onDelete(target.thread)) },
  ];
  const onSpotKey = (event: KeyPress, spot: Spot) => {
    if ((event.key !== 'F2' && event.key !== 'Delete') || event.repeat) return;
    event.preventDefault();
    if (event.key === 'F2') setRenaming({ thread: spot.thread, board: hasMore(spot) ? spot.id : null });
    else without(spot.id, () => (hasMore(spot) ? of.onClose(spot.id) : of.onDelete(spot.thread)));
  };

  return (
    <div
      ref={area}
      className="everything"
      role="region"
      aria-label="All boards"
      data-ground="table"
      data-hold={hold}
      data-closes-up={closesUp && typed === '' ? '' : undefined}
      inert={leaving}
      onScroll={({ currentTarget }) => setDown(Math.round(currentTarget.scrollTop / STEP) * STEP)}
    >
      <div style={{ height }}>
        {found.map((thread, index) => {
          const group = groups[index]!;
          const drawn = group.spots.filter((spot) => inSight(spot.y, spot.w) || spot.id === stop);
          if (drawn.length === 0) return null;
          const single = thread.boards.length === 1;
          return (
            <section key={thread.id} aria-label={thread.title} data-thread={thread.color}>
              <Name head={group.head} thread={thread} large={thread.id === large}>
                {renaming?.thread === thread.id && renaming.board === null ? <Rename name={thread.title} label="Name of this thread" onDone={renamed} /> : null}
              </Name>
              {drawn.map((spot) => (
                <Card
                  key={spot.id}
                  spot={spot}
                  thread={thread}
                  board={thread.boards.find(({ id }) => id === spot.id)!}
                  single={single}
                  on={spot.id === active}
                  lies={spot.id === beside}
                  meant={typed.trim() !== '' && spot.id === stop}
                  tabIndex={spot.id === stop ? 0 : -1}
                  onOpen={() => open(spot)}
                  onMore={(where) => more(spot, where)}
                  onFocus={() => setLast({ id: spot.id, typed })}
                  onKeyDown={(event) => onSpotKey(event, spot)}
                >
                  {renaming?.board === spot.id ? <Rename name={thread.boards.find(({ id }) => id === spot.id)!.name} label="Name of this board" onDone={renamed} /> : null}
                </Card>
              ))}
            </section>
          );
        })}
        {found.length === 0 ? <p className="none-of-them" role="status">None of your boards is called “{typed.trim()}”. The menu looks through everything else.</p> : null}
        {threads.length === 1 && typed === '' ? <p className="only-one" style={{ left: spots[0]?.x }}>Every thread you begin lies here with its boards.</p> : null}
      </div>
      {leaving ? null : <Keys spots={spots} stop={stop} typed={typed} onGo={goTo} onOpen={open} />}
      <Menu handle={handle} title="Board" bare items={items} />
    </div>
  );
}

/** What waits in a thread, where none of its boards says it by itself. */
const waitsIn = ({ state, boards }: HungThread) => (CALLS.includes(state) && !boards.some((board) => board.state === state) ? state : null);

/**
 * The name of a thread over its boards, and what it is about. Over one board a long name takes the second line too, and what
 * waits there is on its lip. `children` is the field for another name.
 */
function Name({ head, thread, large, children }: { readonly head: Rect; readonly thread: HungThread; readonly large: boolean; readonly children: ReactNode }) {
  const single = thread.boards.length === 1;
  const waits = single ? null : waitsIn(thread);
  return (
    <div className={`thread-head${large ? ' large' : single ? ' single' : ''}`} style={{ width: head.w, transform: at(head) }}>
      {children ?? (
        <>
          <h2 data-tip={thread.title}>{thread.title}</h2>
          <small className="clip">
            <Calls state={waits} />
            {waits ?? thread.about}
          </small>
        </>
      )}
    </div>
  );
}

/** One board. `children` is the field for another name. */
function Card({ spot, thread, board, single, on, lies, meant, tabIndex, onOpen, onMore, onFocus, onKeyDown, children }: {
  readonly spot: Spot;
  readonly thread: HungThread;
  readonly board: HungBoard;
  /** It is the only one of its thread, whose name is over it already. */
  readonly single: boolean;
  readonly on: boolean;
  /** It lies beside that one. */
  readonly lies: boolean;
  /** Enter opens this one, wherever the keyboard is. */
  readonly meant: boolean;
  readonly tabIndex: number;
  readonly onOpen: () => void;
  readonly onMore: (where: Parameters<MenuHandle['open']>[0]) => void;
  readonly onFocus: () => void;
  readonly onKeyDown: (event: KeyPress) => void;
  readonly children: ReactNode;
}) {
  const state = single ? thread.state : board.state;
  const about = single ? thread.about : board.about;
  const waits = CALLS.includes(state) ? state : null;
  const label = wordsOf(thread.title, single ? null : board.name, lies ? ON_TABLE : null, about, state);
  return (
    <div
      ref={cards.ref(spot.id)}
      className={`spot${on ? ' on' : lies ? ' lies' : ''}`}
      style={{ ['--w' as string]: `${spot.w}px`, transform: at(spot) } as CSSProperties}
      onContextMenu={(event) => {
        event.preventDefault();
        // The key for it has no place of its own.
        onMore(event.button === 2 ? { x: event.clientX, y: event.clientY } : event.currentTarget);
      }}
    >
      <button type="button" className="face" data-spot={spot.id} data-meant={meant || undefined} tabIndex={tabIndex} aria-label={label} aria-current={on || undefined} aria-keyshortcuts="F2 Delete" onClick={onOpen} onFocus={onFocus} onKeyDown={onKeyDown}>
        <SmallBoard fen={board.fen} flip={board.flip} last={board.last} size={spot.w} stamped />
        {children ? null : (
          <span className="lip">
            <Calls state={state} />
            <span className="clip">{single ? waits : board.name}</span>
          </span>
        )}
      </button>
      {children ? <div className="lip">{children}</div> : (
        <button type="button" className="more-of-spot" tabIndex={-1} aria-label={`More for ${label}`} aria-haspopup="menu" onClick={(event) => onMore(event.currentTarget)}>
          <Icon name="ellipsis" size={16} />
        </button>
      )}
    </div>
  );
}

/** The keys while everything is one step back, wherever the focus is: a letter looks for something, the arrows go along the boards. */
function Keys({ spots, stop, typed, onGo, onOpen }: { readonly spots: readonly Spot[]; readonly stop: string | null; readonly typed: string; readonly onGo: (id: string) => void; readonly onOpen: (spot: Spot) => void }) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isComposing(event) || menu.now() !== null || document.querySelector(':popover-open, dialog[open]') !== null) return;
    const { key, target } = event;
    const field = fieldOfBoards();
    const inField = target === field;
    const done = () => event.preventDefault();
    if (event.ctrlKey || event.metaKey || event.altKey) {
      if (key !== 'z' || event.altKey || typed !== '' || !canUndo(toastNow())) return;
      done();
      pressToast();
    } else if (key === 'Escape') {
      done();
      if (typed === '') back.leave();
      else back.type('');
    } else if (key === 'Enter') {
      const spot = spots.find(({ id }) => id === stop);
      if (!spot || !(inField || target === document.body)) return;
      done();
      onOpen(spot);
    } else if (key.startsWith('Arrow') || key === 'Home' || key === 'End') {
      // In what is typed they go along the letters.
      if (stop === null || (inField && typed !== '' && key !== 'ArrowUp' && key !== 'ArrowDown')) return;
      const at = target instanceof Element ? target.closest<HTMLElement>('[data-spot]')?.dataset.spot : undefined;
      done();
      onGo(at === undefined ? stop : (stepTo(spots, at, key)?.id ?? stop));
    } else if (key.length === 1 && key !== ' ' && !inField && !event.repeat) {
      // Whoever begins to type means the field. It has the focus before the letter is there, and what the pill says gives way to it.
      if (!field) flushSync(hideToast);
      fieldOfBoards()?.focus({ preventScroll: true });
    }
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);
  return null;
}
