// The list: the places of the library, and under them all the threads. A sheet at the left on a table, and over everything
// on a phone.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from 'react';

import { Name } from '../Brand';
import { Icon, type IconName } from '../Icon';
import { Mini } from '../Mini';
import { showInArea } from '../showInArea';
import type { ThreadColor } from '../threads';
import { IconBtn, Menu, useStops, type MenuHandle, type MenuItem } from '../ui';
import { Rename } from './Rename';
import { useRowMotion } from './rowMotion';

/** What is waiting in a thread. "Your move" is the only wording for it, here and everywhere. */
export type ThreadState = 'Not sent' | 'Thinking' | 'New answer' | 'Your move' | 'Paused' | 'Live';
/** In these there is something to see or to do now, which the rail says with a dot. */
export const CALLS: readonly (ThreadState | null)[] = ['Not sent', 'New answer', 'Your move', 'Live'];
/** How many are listed until the older ones are asked for. */
const MOST_ROWS = 30;

export interface SideThread {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly state: ThreadState | null;
  /** The colour it wears. */
  readonly color: ThreadColor;
  readonly fen: string;
  readonly flip: boolean;
}

export interface SidePlace<View extends string> {
  readonly view: View;
  readonly label: string;
  readonly icon: IconName;
  /** A quiet fact at the right, when there is one: "4 to repeat". */
  readonly fact?: string | null;
}

export interface SideProps<View extends string> {
  /** Makes it a thing of the table. */
  readonly ref?: Ref<HTMLElement>;
  /** It is out of sight. */
  readonly away?: boolean;
  readonly threads: readonly SideThread[];
  /** The thread that is on show; null while a page of the library is. */
  readonly open: string | null;
  readonly places: readonly SidePlace<View>[];
  readonly place: View | null;
  /** What else the menu of the thread on show offers. */
  readonly along?: readonly MenuItem[];
  readonly onOpen: (id: string) => void;
  readonly onRename: (id: string, name: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onPlace: (view: View) => void;
  readonly onSearch: () => void;
  readonly onNew: () => void;
  /** Puts it away. */
  readonly onAway: () => void;
}

export function Side<View extends string>(props: SideProps<View>) {
  const { ref, away, places, place, onPlace } = props;
  const stops = useStops(places.length, places.findIndex((one) => one.view === place));
  return (
    <nav ref={ref} className="side" data-sheet="list" data-ground="paper" aria-label="Threads and library" inert={away}>
      <header className="head">
        <Name />
        <IconBtn icon="search" label="Search" hotkey="Ctrl K" onClick={props.onSearch} />
        <IconBtn icon="square-pen" label="New thread" hotkey="Alt N" onClick={props.onNew} />
        <IconBtn className="put-away" icon="arrow-left-to-line" label="Put the list away" hotkey="Ctrl B" onClick={props.onAway} />
      </header>
      <div className="all-of-it">
        <div className="places" role="group" aria-label="Library" {...stops.list}>
          {places.map((one, index) => (
            <button
              key={one.view}
              type="button"
              className={`go${one.view === place ? ' on' : ''}`}
              aria-current={one.view === place ? 'page' : undefined}
              aria-label={one.fact ? `${one.label}, ${one.fact}` : one.label}
              onClick={() => onPlace(one.view)}
              data-ahead={`page:${one.view}`}
              {...stops.stop(index)}
              // Seven different places: the Tab key stops at each, and the arrows go through them as well.
              tabIndex={0}
            >
              <Icon name={one.icon} />
              <span className="grow clip">{one.label}</span>
              {one.fact ? <small>{one.fact}</small> : null}
            </button>
          ))}
        </div>
        <Threads {...props} />
      </div>
    </nav>
  );
}

function Threads<View extends string>({ threads, open, along = [], onOpen, onRename, onDelete }: SideProps<View>) {
  const list = useRef<HTMLDivElement>(null);
  const menu = useRef<MenuHandle>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The row that takes the focus when the one that had it is gone or has its button back. '' is the thread that is begun when the last one goes. */
  const next = useRef<string | null>(null);

  const [all, setAll] = useState(false);
  const newest = all ? threads : threads.slice(0, MOST_ROWS);
  const shown = threads.find((one) => one.id === open);
  const rows = shown && !newest.includes(shown) ? [...newest, shown] : newest;
  const at = rows.findIndex((one) => one.id === open);
  const stops = useStops(rows.length, at);
  useRowMotion(list, rows.map((one) => one.id).join(' '));
  useEffect(() => {
    if (open) showInArea(list.current?.querySelector(`[data-row="${CSS.escape(open)}"]`), 'nearest');
  }, [open]);
  useLayoutEffect(() => {
    if (next.current === null || renaming) return;
    list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(next.current || (open ?? ''))}"] > .thread`)?.focus();
    next.current = null;
  });

  const remove = (id: string) => {
    const index = rows.findIndex((one) => one.id === id);
    if (list.current?.contains(document.activeElement)) next.current = (rows[index + 1] ?? rows[index - 1])?.id ?? '';
    onDelete(id);
  };
  const more = (id: string, where: Parameters<MenuHandle['open']>[0]) => {
    setTarget(id);
    menu.current?.open(where);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, id: string) => {
    if (event.key !== 'F2' && event.key !== 'Delete') return;
    event.preventDefault();
    // Once for each press: held down, the key would go on to the row that takes the focus next.
    if (event.repeat) return;
    if (event.key === 'F2') setRenaming(id);
    else remove(id);
  };
  const onContextMenu = (event: MouseEvent<HTMLElement>, id: string) => {
    event.preventDefault();
    // The menu key has no place of its own, so the menu stands at the row.
    more(id, event.button === 2 ? { x: event.clientX, y: event.clientY } : event.currentTarget);
  };
  const items: readonly MenuItem[] = [
    { id: 'rename', label: 'Rename', hotkey: 'F2', run: () => setRenaming(target) },
    ...(target === open ? along : []),
    { id: 'delete', label: 'Delete', hotkey: 'Del', run: () => target && remove(target) },
  ];
  return (
    <div className="threads">
      <h2>Threads</h2>
      <div ref={list} role="group" aria-label="Threads" {...stops.list}>
        {rows.map((row, index) => (
          <div key={row.id} className={`slot-of-thread${row.id === open ? ' on' : ''}`} data-row={row.id} data-thread={row.color}>
            {renaming === row.id ? (
              <div className="thread">
                <Mini fen={row.fen} flip={row.flip} />
                <Rename
                  name={row.title}
                  label="Name of this thread"
                  onDone={(name, byKey) => {
                    if (name !== null) onRename(row.id, name);
                    if (byKey) next.current = row.id;
                    setRenaming(null);
                  }}
                />
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="thread"
                  aria-current={row.id === open || undefined}
                  onClick={() => onOpen(row.id)}
                  onKeyDown={(event) => onKeyDown(event, row.id)}
                  onContextMenu={(event) => onContextMenu(event, row.id)}
                  data-ahead={`thread:${row.id}`}
                  {...stops.stop(index)}
                >
                  <Mini fen={row.fen} flip={row.flip} />
                  <span className="grow">
                    <b className="clip">{row.title}</b>
                    <small>
                      <span className="clip">{row.about}</span>
                      {row.state ? <span className="state">{row.state}</span> : null}
                    </small>
                  </span>
                </button>
                <button type="button" className="more-of" tabIndex={-1} aria-label={`More about ${row.title}`} aria-haspopup="menu" onClick={(event) => more(row.id, event.currentTarget)}>
                  <Icon name="ellipsis" />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      {rows.length < threads.length ? (
        <button
          type="button"
          className="go"
          onClick={() => {
            next.current = threads.find((one) => !rows.includes(one))?.id ?? null;
            setAll(true);
          }}
        >
          {`Show ${threads.length - rows.length} older`}
        </button>
      ) : null}
      <Menu handle={menu} title="Thread" bare items={items} />
    </div>
  );
}
