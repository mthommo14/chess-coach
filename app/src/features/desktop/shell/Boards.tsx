// The boards of the thread on show, over the board: a plain name while there is one, tabs from two.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';

import { Icon } from '../Icon';
import { Mini } from '../Mini';
import { MenuBtn, Menu, type MenuHandle, type MenuItem } from '../ui';
import { Paste } from './Paste';
import { Rename } from './Rename';

export interface BoardTab {
  readonly id: string;
  readonly name: string;
  readonly fen: string;
  readonly flip: boolean;
}

export interface BoardTabsProps {
  readonly boards: readonly BoardTab[];
  readonly active: string;
  readonly onOpen: (id: string) => void;
  /** Left out where the boards belong to a page of the library: those cannot be named, closed or added to. */
  readonly edit?: {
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
  };
}

export function BoardTabs({ boards, active, onOpen, edit }: BoardTabsProps) {
  const row = useRef<HTMLDivElement>(null);
  const menu = useRef<MenuHandle>(null);
  const [target, setTarget] = useState(active);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  /** The tab that had the keyboard is gone or was a field for a while, so the board on show takes it. */
  const refocus = useRef(false);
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
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: boards.length - 1 }[event.key];
    if (to !== undefined) {
      const next = boards[(to + boards.length) % boards.length]!;
      onOpen(next.id);
      row.current?.querySelector<HTMLElement>(`[data-board="${CSS.escape(next.id)}"]`)?.focus();
    } else if (edit && (event.key === 'F2' || event.key === 'Delete')) {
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
  const only = boards.length === 1 ? boards[0]! : null;
  return (
    <div className="boards">
      {only ? (
        <div className="only" onContextMenu={(event) => onContextMenu(event, only.id)}>
          {renaming === only.id ? <Rename name={only.name} label="Name of this board" onDone={(name, byKey) => renamed(only.id, name, byKey)} /> : <h2 className="clip" onDoubleClick={edit && (() => setRenaming(only.id))}>{only.name}</h2>}
        </div>
      ) : (
        <div ref={row} className="tablist" role="tablist" aria-label="Boards of this thread">
          {boards.map((board, index) => {
            const on = board.id === active;
            if (renaming === board.id) {
              return (
                <div key={board.id} className="boardtab on">
                  <Mini fen={board.fen} flip={board.flip} size={16} />
                  <Rename name={board.name} label="Name of this board" onDone={(name, byKey) => renamed(board.id, name, byKey)} />
                </div>
              );
            }
            return (
              <button
                key={board.id}
                type="button"
                role="tab"
                className={`boardtab${on ? ' on' : ''}`}
                data-board={board.id}
                aria-selected={on}
                aria-controls="board"
                aria-haspopup={on && edit ? 'menu' : undefined}
                tabIndex={on ? 0 : -1}
                onClick={(event) => (on ? more(board.id, event.currentTarget) : onOpen(board.id))}
                onAuxClick={(event) => event.button === 1 && edit && close(board.id)}
                onContextMenu={(event) => onContextMenu(event, board.id)}
                onKeyDown={(event) => onKeyDown(event, index)}
              >
                <Mini fen={board.fen} flip={board.flip} size={16} />
                <span className="clip">{board.name}</span>
              </button>
            );
          })}
        </div>
      )}
      {edit ? (
        <>
          <MenuBtn
            title="New board in this thread"
            label="New board in this thread"
            className="ib"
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
          <Menu handle={menu} title="Board" bare items={only ? [rename] : [rename, shut]} />
          {pasting ? <Paste onPaste={edit.onPaste} onClose={() => setPasting(false)} /> : null}
        </>
      ) : null}
    </div>
  );
}
