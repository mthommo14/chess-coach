// The boards that hang from the far edge of the table: those of the open thread as tabs, and then the threads used last, each
// with its boards behind each other. Only their names are seen. One comes down under the pointer, a press takes it to the
// table, and a hand can hang them in another order or pull one down beside the board. boards/edge.ts says where they hang.
import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';

import type { Rect, SideOf } from '../geometry';
import { Icon } from '../Icon';
import { SmallBoard } from '../Mini';
import type { HungBoard, HungThread } from '../store/hanging';
import type { ThreadColor } from '../threads';
import { Menu, MenuBtn, useStops, type MenuHandle, type MenuItem } from '../ui';
import { BEHIND, edgeOf, LIP, type Edge, type Hanging } from './boards/edge';
import { Face, ON_TABLE, wordsOf } from './boards/Face';
import { cards, rectOf } from './boards/forward';
import { useComesDown } from './boards/useComesDown';
import { usePulledDown, type Held } from './boards/usePulledDown';
import { Rename } from './Rename';
import { CALLS } from './Side';

/** What can be done with the boards of a thread. */
export interface BoardEdit {
  /** One alone has the name of its thread, and names that. */
  readonly onRename: (id: string, name: string) => void;
  readonly onClose: (id: string) => void;
  /** Hangs it at another place among them, counted without itself. */
  readonly onHang: (id: string, to: number) => void;
  /** Lays it beside the one on the table, at the side where a hand let it go, and puts it back. Left out where there is no room for two. */
  readonly onBeside?: (id: string, side?: SideOf) => void;
  readonly onBack: (id: string) => void;
  readonly onAdd: (which: 'same' | 'start') => void;
  /** Not from a puzzle that is to be solved: on a board of its own Stockfish would say the answer. */
  readonly canCopy: boolean;
  /** Asks for a game or a position from somewhere else, in a window of the page. */
  readonly onPaste: () => void;
  /** A game against somebody, and a position that is put together by hand. */
  readonly onGame: () => void;
  readonly onSetUp: () => void;
}

/** And with the other threads. */
export interface ThreadEdit {
  readonly onOpen: (id: string) => void;
  readonly onRename: (id: string, name: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onAway: (id: string) => void;
  /** Hangs it between two others, by the numbers these hang by. */
  readonly onHang: (id: string, before: number | null, after: number | null) => void;
}

/** Where one hangs that is moved to another place in its row. */
const movedTo = <T extends { readonly id: string }>(row: readonly T[], id: string, to: number): readonly T[] => {
  const others = row.filter((one) => one.id !== id);
  return [...others.slice(0, to), ...row.filter((one) => one.id === id), ...others.slice(to)];
};
const styleOf = ({ x, behind }: Hanging): CSSProperties => ({ ['--x' as string]: `${x}px`, ['--y' as string]: `${behind * BEHIND.y}px` });

export function Rail({ width, phone, color, boards, active, beside = null, edit, threads, of, onBoard, onNew, onAll }: {
  /** How wide the window is, which says how many have room. */
  readonly width: number;
  readonly phone: boolean;
  /** The wood of the boards. */
  readonly color: ThreadColor;
  readonly boards: readonly HungBoard[];
  readonly active: string;
  /** The other one on the table, where two lie there. */
  readonly beside?: string | null;
  /** Left out where the boards belong to a page of the library: those cannot be named, closed or added to. */
  readonly edit?: BoardEdit;
  readonly threads: readonly HungThread[];
  readonly of: ThreadEdit;
  readonly onBoard: (id: string) => void;
  readonly onNew: () => void;
  readonly onAll: () => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const hover = useComesDown();

  const own = held ? movedTo(boards, held.id, held.to) : boards;
  const others = held ? movedTo(threads, held.id, held.to) : threads;
  const edge = useMemo(
    () => edgeOf({ width, phone, own: own.map(({ id }) => id), on: active, others: others.map(pileOf) }),
    [width, phone, own, active, others],
  );
  const inHand = held && (threads.find(({ id }) => id === held.id)?.active ?? held.id);
  const shown = useRef(active);
  /** How far a finger has pulled it along, as it was said last. To ask the row itself in the middle of a change lays the whole window out. */
  const along = useRef(0);
  useLayoutEffect(() => {
    const row = rail.current!;
    const all = [...edge.own, ...edge.others.flat()];
    const places = new Map(all.map(({ id, x, behind }): [string, Rect] => [id, { x, y: behind * BEHIND.y - edge.w, w: edge.w, h: edge.w + LIP }]));
    // On a phone the row goes on past the edge of the window, and a board that comes to the table is in sight in it.
    const before = along.current;
    const place = places.get(active);
    if (phone && place && shown.current !== active && (place.x < before || place.x + place.w > before + row.clientWidth - ROOM_FOR_ALL)) {
      row.scrollLeft = place.x - 8;
      along.current = row.scrollLeft;
    }
    shown.current = active;
    cards.hang(places, { lies: [active, beside], held: inHand, along: () => along.current, by: along.current - before });
  }, [edge, inHand, phone, active, beside]);

  const inSight = new Set([...edge.own.map(({ id }) => id), ...edge.others.map(([first]) => first!.id)]);
  const waits = [...boards, ...threads.map((thread) => ({ id: thread.active, state: thread.state }))].some(({ id, state }) => !inSight.has(id) && CALLS.includes(state));
  return (
    <div ref={rail} className="rail" data-ground="table" onScroll={() => (along.current = rail.current!.scrollLeft)} style={{ ['--w' as string]: `${edge.w}px`, ['--end' as string]: `${edge.plus}px` }}>
      <div className="along">
        {held?.room ? <i className={`room${beside === null ? '' : ' over'}`} style={{ left: held.room.at.x, top: held.room.at.y, width: held.room.at.w, height: held.room.at.h }} /> : null}
        {edge.own.length > 0 ? <BoardTabs edge={edge} color={color} boards={own} active={active} beside={beside} edit={edit} hover={hover} onHeld={setHeld} onOpen={onBoard} /> : null}
        {edge.others.length > 0 ? <Threads edge={edge} threads={others} of={of} hover={hover} onHeld={setHeld} /> : null}
        <MenuBtn title="Something new" label="Something new" className="something-new" bare items={newItems({ edit, onNew })}>
          <Icon name="plus" size={16} />
        </MenuBtn>
      </div>
      <button type="button" className="all-boards" aria-label={waits ? 'All boards, something waits there' : 'All boards'} data-key="B" data-tip={phone ? undefined : 'All boards'} onClick={onAll}>
        <Icon name="layout-grid" size={16} />
        <span>All boards</span>
        {waits ? <i className="calls" /> : null}
      </button>
    </div>
  );
}

/** The button for all boards lies over the end of the row on a phone. */
const ROOM_FOR_ALL = 48;

/** The board that comes forward with a thread is in front, and its others look out from behind it. */
const pileOf = ({ active, boards }: HungThread): readonly string[] => [active, ...boards.flatMap(({ id }) => (id === active ? [] : id))];

function newItems({ edit, onNew }: { readonly edit?: BoardEdit; readonly onNew: () => void }): readonly MenuItem[] {
  const thread: MenuItem = { id: 'new', label: 'New thread', icon: 'square-pen', hotkey: 'Alt N', run: onNew };
  if (!edit) return [thread];
  return [
    thread,
    ...(edit.canCopy ? [{ id: 'same', head: 'A board in this thread', label: 'Same position', run: () => edit.onAdd('same') }] : []),
    { id: 'start', head: edit.canCopy ? undefined : 'A board in this thread', label: 'From the start', run: () => edit.onAdd('start') },
    { id: 'paste', label: 'Paste a game or a position', run: edit.onPaste },
    { id: 'setup', label: 'Set up a position', run: edit.onSetUp },
    { id: 'game', label: 'A new game', run: edit.onGame },
  ];
}

type Hover = ReturnType<typeof useComesDown>;

/** The menu that a right press, a finger that stays, or a key opens for one of them. The board stays down as long as it is open. */
function useMenu(hover: Hover) {
  const menu = useRef<MenuHandle>(null);
  const [of, setOf] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  return {
    menu,
    of,
    /** It is down for its menu. */
    isDown: (id: string) => open && of === id,
    onOpen: (now: boolean) => {
      setOpen(now);
      if (!now) hover.up();
    },
    more: (id: string, where: Parameters<MenuHandle['open']>[0]) => {
      setOf(id);
      // Under all that is said of the board, which is more than its edge while it is down.
      menu.current?.open((where instanceof Element && where.querySelector('.whole-name')) || where);
    },
  };
}

/** The boards of the thread on show. The Tab key stops once, and the arrow keys go along them. */
function BoardTabs({ edge, color, boards, active, beside, edit, hover, onHeld, onOpen }: {
  readonly edge: Edge;
  readonly color: ThreadColor;
  readonly boards: readonly HungBoard[];
  readonly active: string;
  readonly beside: string | null;
  readonly edit?: BoardEdit;
  readonly hover: Hover;
  readonly onHeld: (held: Held | null) => void;
  readonly onOpen: (id: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The tab that had the keyboard is gone or was a field for a while, so the board on show takes it. */
  const refocus = useRef(false);
  const { menu, of, isDown, onOpen: onMenu, more } = useMenu(hover);
  const many = boards.length > 1;
  const ids = boards.map(({ id }) => id);
  useLayoutEffect(() => {
    if (!refocus.current || renaming) return;
    refocus.current = false;
    row.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  });

  const close = (id: string) => {
    if (row.current?.contains(document.activeElement)) refocus.current = true;
    edit?.onClose(id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, id: string) => {
    const index = ids.indexOf(id);
    const to = many ? { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: ids.length - 1 }[event.key] : undefined;
    if (to !== undefined && event.shiftKey) edit?.onHang(id, Math.max(0, Math.min(ids.length - 1, to)));
    else if (to !== undefined) {
      refocus.current = true;
      onOpen(ids[(to + ids.length) % ids.length]!);
    } else if (edit && (event.key === 'F2' || (event.key === 'Delete' && many))) {
      // Once for each press: held down, the key would go on to the tab that takes the focus next.
      if (!event.repeat) (event.key === 'F2' ? setRenaming : close)(id);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const renamed = (id: string, name: string | null, byKey: boolean) => {
    if (name !== null) edit?.onRename(id, name);
    refocus.current = byKey;
    setRenaming(null);
  };
  const lies = of === active || of === beside;
  const items: readonly MenuItem[] = of === null ? [] : [
    ...(beside !== null && lies ? [{ id: 'back', label: 'Put it back', run: () => edit?.onBack(of) }] : []),
    ...(edit?.onBeside && !lies ? [{ id: 'beside', label: 'Put it beside', run: () => edit.onBeside?.(of) }] : []),
    { id: 'rename', label: 'Rename', hotkey: 'F2', run: () => setRenaming(of) },
    ...(many ? [{ id: 'close', label: 'Close', hotkey: 'Del', run: () => close(of) }] : []),
  ];
  return (
    <>
      <div ref={row} role="tablist" aria-label="Boards of this thread" data-thread={color}>
        {edge.own.map((place) => {
          const board = boards.find(({ id }) => id === place.id)!;
          const on = board.id === active;
          const lies = on || board.id === beside;
          if (renaming === board.id) {
            return (
              <div key={board.id} ref={cards.ref(board.id)} className={`card${on ? ' on' : ''}`} style={styleOf(place)}>
                <div className="lip"><Rename name={board.name} label={many ? 'Name of this board' : 'Name of this thread'} onDone={(name, byKey) => renamed(board.id, name, byKey)} /></div>
              </div>
            );
          }
          return (
            <Pulled
              key={board.id}
              id={board.id}
              row={ids}
              beside={edit?.onBeside !== undefined && !lies}
              fixed={!edit}
              lies={on}
              hover={hover}
              onHeld={onHeld}
              onHang={(to) => edit?.onHang(board.id, to)}
              onLay={(side) => edit?.onBeside?.(board.id, side)}
              onOpen={() => onOpen(board.id)}
              onMore={edit ? (where) => more(board.id, where) : null}
              away={many && edit ? { label: 'Close', run: () => close(board.id) } : null}
              set={{
                role: 'tab',
                className: `card${on ? ' on' : ''}${lies ? ' lies' : ''}`,
                'aria-selected': on,
                'aria-controls': on ? 'board' : undefined,
                'aria-haspopup': on && edit ? 'menu' : undefined,
                'aria-label': wordsOf(board.name, ...(on ? [] : [lies ? ON_TABLE : null, board.about]), board.state),
                tabIndex: on ? 0 : -1,
                style: styleOf(place),
                onKeyDown: (event) => onKeyDown(event, board.id),
                ...{ 'data-board': board.id, 'data-down': !lies && (hover.down === board.id || isDown(board.id)) ? '' : undefined, 'data-tip': lies ? board.name : undefined },
              }}
            >
              <Face board={board} name={board.name} about={board.about} state={board.state} size={edge.w} gone={lies} />
            </Pulled>
          );
        })}
      </div>
      {edit ? <Menu handle={menu} title="Board" bare items={items} onOpen={onMenu} /> : null}
    </>
  );
}

/** One of them to press, to hold and to pull. */
function Pulled({ set, children, hover, lies = false, onOpen, onMore, away, ...pull }: Parameters<typeof usePulledDown>[0] & {
  readonly set: ComponentProps<'button'>;
  readonly children: ReactNode;
  readonly hover: Hover;
  /** It is on the table, and a press has nothing to open. */
  readonly lies?: boolean;
  /** The menu, where the pointer is or beside this. Null where there is none. */
  readonly onMore: ((where: Parameters<MenuHandle['open']>[0]) => void) | null;
  /** What its x and a middle press do. */
  readonly away: { readonly label: string; readonly run: () => void } | null;
}) {
  const { onPointerDown } = usePulledDown({ ...pull, onOpen });
  /** A finger that had stayed has the menu now, and the click after it opens nothing. That of a key counts no presses. */
  const stayed = useRef(false);
  const down = hover.on(pull.id);
  return (
    <button
      type="button"
      ref={cards.ref(pull.id)}
      {...set}
      {...down}
      onPointerDown={(event) => {
        stayed.current = false;
        down.onPointerDown(event);
        onPointerDown(event);
      }}
      onPointerUp={(event) => {
        if (!hover.lift()) return;
        stayed.current = true;
        // Without a menu it has no reason to stay down.
        if (!onMore) return hover.up();
        // At the end of a press the browser closes every menu that was open in it, this one too if it came any sooner.
        const button = event.currentTarget;
        requestAnimationFrame(() => onMore(button));
      }}
      onClick={(event) => {
        if (stayed.current && event.detail > 0) return;
        if (lies && onMore) return onMore(event.currentTarget);
        const place = rectOf(event.currentTarget);
        onOpen();
        cards.comesFrom(place);
        hover.up();
      }}
      onAuxClick={(event) => event.button === 1 && away?.run()}
      onContextMenu={(event: MouseEvent<HTMLElement>) => {
        if (!onMore) return;
        event.preventDefault();
        // A finger gets it as it is lifted, or its own lifting would close it again.
        if ((event.nativeEvent as PointerEvent).pointerType !== 'touch') onMore(event.button === 2 ? { x: event.clientX, y: event.clientY } : event.currentTarget);
      }}
    >
      {children}
      {away ? (
        // For a mouse. No button can stand in a button, and the keyboard and a finger have the same in the menu of the tab.
        <span
          className="closes"
          aria-hidden
          data-tip={away.label}
          onPointerDown={(event) => {
            // The tab is not pressed and not taken in the hand, and what hangs under the pointer once this one is gone does not come down.
            event.stopPropagation();
            down.onPointerDown(event);
          }}
          onClick={(event) => {
            event.stopPropagation();
            away.run();
          }}
        >
          <Icon name="x" size={14} />
        </span>
      ) : null}
    </button>
  );
}

/** The other threads, the one used last first. One stop of the Tab key too. */
function Threads({ edge, threads, of, hover, onHeld }: { readonly edge: Edge; readonly threads: readonly HungThread[]; readonly of: ThreadEdit; readonly hover: Hover; readonly onHeld: (held: Held | null) => void }) {
  const row = useRef<HTMLElement>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The place of one that is gone or was a field for a while. */
  const refocus = useRef<number | null>(null);
  const { menu, of: target, isDown, onOpen: onMenu, more } = useMenu(hover);
  const shown = threads.slice(0, edge.others.length);
  const { list, stop } = useStops(shown.length);
  useLayoutEffect(() => {
    if (refocus.current === null || renaming) return;
    const stops = row.current?.querySelectorAll<HTMLElement>('[data-stop]') ?? [];
    stops[Math.min(refocus.current, stops.length - 1)]?.focus();
    refocus.current = null;
  });

  const placeOf = (id: string) => shown.findIndex((thread) => thread.id === id);
  const gone = (id: string, how: (id: string) => void) => {
    if (row.current?.contains(document.activeElement)) refocus.current = placeOf(id);
    hover.up();
    how(id);
  };
  /** `to` is counted without itself. */
  const hang = (id: string, to: number) => {
    const rest = threads.filter((thread) => thread.id !== id);
    of.onHang(id, rest[to - 1]?.hangs ?? null, rest[to]?.hangs ?? null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, id: string) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by && event.shiftKey) hang(id, Math.max(0, Math.min(shown.length - 1, placeOf(id) + by)));
    else if (event.key !== 'F2' && event.key !== 'Delete') return;
    else if (!event.repeat && event.key === 'F2') setRenaming(id);
    else if (!event.repeat) gone(id, of.onDelete);
    event.preventDefault();
    event.stopPropagation();
  };
  const items: readonly MenuItem[] = target === null ? [] : [
    { id: 'open', label: 'Open', run: () => of.onOpen(target) },
    { id: 'rename', label: 'Rename', hotkey: 'F2', run: () => setRenaming(target) },
    { id: 'away', label: 'Put away', run: () => gone(target, of.onAway) },
    { id: 'delete', label: 'Delete', hotkey: 'Del', run: () => gone(target, of.onDelete) },
  ];
  return (
    <>
      <nav ref={row} aria-label="Threads used last" {...list}>
        {shown.map((thread, index) => {
          const { id, title, about, state, color } = thread;
          const [first, ...behind] = edge.others[index]!;
          const board = (one: string) => thread.boards.find((each) => each.id === one)!;
          const front = board(thread.active);
          return (
            <div key={id} className="pile" data-thread={color} data-down={hover.down === first!.id || isDown(id) ? '' : undefined}>
              {[...behind].reverse().map((place) => (
                <div key={place.id} ref={cards.ref(place.id)} className="card behind" style={styleOf(place)} aria-hidden>
                  <SmallBoard fen={board(place.id).fen} flip={board(place.id).flip} size={edge.w} />
                  <span className="lip" />
                </div>
              ))}
              {renaming === id ? (
                <div ref={cards.ref(front.id)} className="card" style={styleOf(first!)}>
                  <div className="lip">
                    <Rename
                      name={title}
                      label="Name of this thread"
                      onDone={(name, byKey) => {
                        if (name !== null) of.onRename(id, name);
                        if (byKey) refocus.current = index;
                        setRenaming(null);
                      }}
                    />
                  </div>
                </div>
              ) : (
                <Pulled
                  id={front.id}
                  row={shown.map((one) => one.active)}
                  beside={false}
                  hover={hover}
                  onHeld={(held) => onHeld(held && { ...held, id })}
                  onHang={(to) => hang(id, to)}
                  onLay={() => undefined}
                  onOpen={() => of.onOpen(id)}
                  onMore={(where) => more(id, where)}
                  away={{ label: 'Put away', run: () => gone(id, of.onAway) }}
                  set={{
                    className: 'card',
                    'aria-label': wordsOf(title, about, state),
                    style: styleOf(first!),
                    onKeyDown: (event) => onKeyDown(event, id),
                    ...stop(index),
                    ...{ 'data-ahead': `thread:${id}` },
                  }}
                >
                  <Face board={front} name={title} about={about} state={state} size={edge.w} />
                </Pulled>
              )}
            </div>
          );
        })}
      </nav>
      <Menu handle={menu} title="Thread" bare items={items} onOpen={onMenu} />
    </>
  );
}
