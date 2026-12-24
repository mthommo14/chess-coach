// The boards that hang from the far edge of the table: those of the open thread as tabs in its wood, and then the threads
// used last, each in its own. A press takes one off the rail and puts it on the table.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';

import { Icon } from '../Icon';
import type { ThreadColor } from '../threads';
import { IconBtn, Menu, MenuBtn, type MenuHandle, type MenuItem } from '../ui';
import { Paste } from './Paste';
import { Rename } from './Rename';
import { CALLS, type ThreadState } from './Side';

export interface RailBoard {
  readonly id: string;
  readonly name: string;
}

export interface RailThread {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly state: ThreadState | null;
  /** The colour it wears. */
  readonly color: ThreadColor;
}

/** What can be done with the boards of a thread. */
export interface BoardEdit {
  readonly onRename: (id: string, name: string) => void;
  readonly onClose: (id: string) => void;
  readonly onAdd: (which: 'same' | 'start') => void;
  /** Not from a puzzle that is to be solved: on a board of its own Stockfish would say the answer. */
  readonly canCopy: boolean;
  /** False when it is neither a game nor a position. */
  readonly onPaste: (text: string) => boolean;
  /** A game against somebody, and a position that is put together by hand. */
  readonly onGame: () => void;
  readonly onSetUp: () => void;
}

/** A card and the room after it, in pixels, and all that stands on the rail beside the cards. */
const CARD = 140;
const REST = 250;

export function Rail({ width, phone, color, boards, active, edit, threads, onBoard, onThread, onNew, onAll }: {
  /** How wide the window is, which says how many cards have room. */
  readonly width: number;
  readonly phone: boolean;
  /** The wood of the boards. */
  readonly color: ThreadColor;
  readonly boards: readonly RailBoard[];
  readonly active: string;
  /** Left out where the boards belong to a page of the library: those cannot be named, closed or added to. */
  readonly edit?: BoardEdit;
  readonly threads: readonly RailThread[];
  readonly onBoard: (id: string) => void;
  readonly onThread: (id: string) => void;
  readonly onNew: () => void;
  readonly onAll: () => void;
}) {
  const room = phone ? 0 : Math.max(0, Math.floor((width - REST - boards.length * CARD) / CARD));
  return (
    <div className="rail" data-ground="table">
      {boards.length > 0 ? <BoardTabs color={color} boards={boards} active={active} onOpen={onBoard} edit={edit} /> : null}
      {room > 0 && threads.length > 0 ? (
        <nav className="cards" aria-label="Threads used last">
          {threads.slice(0, room).map(({ id, title, about, state, color: wood }) => (
            <button
              key={id}
              type="button"
              className="card"
              data-thread={wood}
              data-ahead={`thread:${id}`}
              data-tip={[about, state].filter(Boolean).join(', ') || title}
              aria-label={[title, about, state].filter(Boolean).join(', ')}
              onClick={() => onThread(id)}
            >
              {CALLS.includes(state) ? <i className="calls" /> : null}
              <span className="clip">{title}</span>
            </button>
          ))}
        </nav>
      ) : null}
      {phone ? null : <IconBtn className="new-thread" icon="square-pen" size={16} label="New thread" hotkey="Alt N" onClick={onNew} />}
      <span className="grow" />
      <button type="button" className="all-boards" aria-label="All boards" onClick={onAll}>
        <Icon name="layout-grid" size={16} />
        <span>All boards</span>
      </button>
    </div>
  );
}

/** The boards of the thread on show. The Tab key stops once, and the arrow keys go along them. */
export function BoardTabs({ color, boards, active, onOpen, edit }: {
  readonly color: ThreadColor;
  readonly boards: readonly RailBoard[];
  readonly active: string;
  readonly onOpen: (id: string) => void;
  readonly edit?: BoardEdit;
}) {
  const row = useRef<HTMLDivElement>(null);
  const menu = useRef<MenuHandle>(null);
  const [target, setTarget] = useState(active);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  /** The tab that had the keyboard is gone or was a field for a while, so the board on show takes it. */
  const refocus = useRef(false);
  const many = boards.length > 1;
  useEffect(() => {
    row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, boards.length]);
  useLayoutEffect(() => {
    if (!refocus.current || renaming) return;
    refocus.current = false;
    row.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  });

  const close = (id: string) => {
    if (row.current?.contains(document.activeElement)) refocus.current = true;
    edit?.onClose(id);
  };
  const more = (id: string, where: Parameters<MenuHandle['open']>[0]) => {
    if (!edit) return;
    setTarget(id);
    menu.current?.open(where);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const { id } = boards[index]!;
    const to = many ? { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: boards.length - 1 }[event.key] : undefined;
    if (to !== undefined) {
      const next = boards[(to + boards.length) % boards.length]!;
      onOpen(next.id);
      row.current?.querySelector<HTMLElement>(`[data-board="${CSS.escape(next.id)}"]`)?.focus();
    } else if (edit && (event.key === 'F2' || (event.key === 'Delete' && many))) {
      // Once for each press: held down, the key would go on to the tab that takes the focus next.
      if (!event.repeat) (event.key === 'F2' ? setRenaming : close)(id);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onContextMenu = (event: MouseEvent<HTMLElement>, id: string) => {
    if (!edit) return;
    event.preventDefault();
    more(id, event.button === 2 ? { x: event.clientX, y: event.clientY } : event.currentTarget);
  };
  const renamed = (id: string, name: string | null, byKey: boolean) => {
    if (name !== null) edit?.onRename(id, name);
    refocus.current = byKey;
    setRenaming(null);
  };
  const rename: MenuItem = { id: 'rename', label: 'Rename', hotkey: 'F2', run: () => setRenaming(target) };
  const shut: MenuItem = { id: 'close', label: 'Close', hotkey: 'Del', run: () => close(target) };
  return (
    <>
      <div ref={row} className="cards" role="tablist" aria-label="Boards of this thread" data-thread={color}>
        {boards.map((board, index) => {
          const on = board.id === active;
          if (renaming === board.id) {
            return (
              <div key={board.id} className="card on">
                <Rename name={board.name} label="Name of this board" onDone={(name, byKey) => renamed(board.id, name, byKey)} />
              </div>
            );
          }
          return (
            <button
              key={board.id}
              type="button"
              role="tab"
              className={`card${on ? ' on' : ''}`}
              data-board={board.id}
              aria-selected={on}
              aria-controls="board"
              aria-haspopup={on && edit ? 'menu' : undefined}
              tabIndex={on ? 0 : -1}
              onClick={(event) => (on ? more(board.id, event.currentTarget) : onOpen(board.id))}
              onAuxClick={(event) => event.button === 1 && many && edit && close(board.id)}
              onContextMenu={(event) => onContextMenu(event, board.id)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <span className="clip">{board.name}</span>
            </button>
          );
        })}
      </div>
      {edit ? (
        <>
          <MenuBtn
            title="New board in this thread"
            label="New board in this thread"
            className="ib add-board"
            bare
            items={[
              ...(edit.canCopy ? [{ id: 'same', label: 'Same position', run: () => edit.onAdd('same') }] : []),
              { id: 'start', label: 'From the start', run: () => edit.onAdd('start') },
              { id: 'paste', label: 'Paste a game or a position', run: () => setPasting(true) },
              { id: 'setup', label: 'Set up a position', run: edit.onSetUp },
              { id: 'game', label: 'A new game', run: edit.onGame },
            ]}
          >
            <Icon name="plus" />
          </MenuBtn>
          <Menu handle={menu} title="Board" bare items={many ? [rename, shut] : [rename]} />
          {pasting ? <Paste onPaste={edit.onPaste} onClose={() => setPasting(false)} /> : null}
        </>
      ) : null}
    </>
  );
}
