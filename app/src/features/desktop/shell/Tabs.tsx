import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { closeBoard, openBoard } from '../drive/actions';
import { Icon, type IconName } from '../Icon';
import { workOf } from '../coach/work';
import type { Subject, Tab } from '../store/model';
import { focusTab, renameTab, tabNames } from '../store/tabs';
import { useWorkspace, workspace } from '../store/workspace';
import { IconBtn } from '../ui';

const ICON: Record<Subject['kind'], IconName> = { play: 'board', game: 'library', puzzles: 'puzzle', lesson: 'book-open' };
const go = (id: string) => workspace.update((space) => focusTab(space, id));

/** The boards that are open. A double click or F2 renames one, Delete or a middle click closes it. */
export function Tabs() {
  const { tabs, active } = useWorkspace();
  const names = tabNames(tabs);
  const [renaming, setRenaming] = useState<string | null>(null);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, tabs.length]);
  /** The button that had the keyboard is going away, so the board on show takes it. */
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current || renaming) return;
    refocus.current = false;
    row.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, [tabs, renaming]);
  const close = (id: string) => {
    refocus.current = true;
    closeBoard(id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const at = tabs.findIndex((tab) => tab.id === (event.target as HTMLElement).dataset.tab);
    if (at === -1) return;
    const { id } = tabs[at]!;
    if (event.key === 'F2') setRenaming(id);
    else if (event.key === 'Delete') close(id);
    else {
      const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (to === undefined) return;
      const next = tabs[(to + tabs.length) % tabs.length]!;
      go(next.id);
      row.current?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
    }
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div className="tabs">
      <div ref={row} role="tablist" aria-label="Boards" onKeyDown={onKeyDown}>
        {tabs.map((tab, index) => {
          const name = names[index]!;
          const on = tab.id === active;
          return (
            <div key={tab.id} className={`tab${on ? ' active' : ''}`} role="presentation" onAuxClick={(event) => event.button === 1 && close(tab.id)}>
              {renaming === tab.id ? (
                <Rename tab={tab} name={name} onDone={() => setRenaming(null)} onKey={() => (refocus.current = true)} />
              ) : (
                <button type="button" role="tab" data-tab={tab.id} aria-selected={on} aria-controls="board" tabIndex={on ? 0 : -1} title={name} onClick={() => go(tab.id)} onDoubleClick={() => setRenaming(tab.id)}>
                  <Icon name={!on && workOf(tab.chat) ? 'loader-circle' : ICON[tab.subject.kind]} className={!on && workOf(tab.chat) ? 'spinner' : ''} />
                  <span className="clip">{name}</span>
                </button>
              )}
              <button type="button" className="close" aria-label={`Close ${name}`} tabIndex={on ? 0 : -1} onClick={() => close(tab.id)}>
                <Icon name="x" />
              </button>
            </div>
          );
        })}
      </div>
      <IconBtn className="add" icon="plus" label="New board" onClick={openBoard} />
    </div>
  );
}

function Rename({ tab, name, onDone, onKey }: { readonly tab: Tab; readonly name: string; readonly onDone: () => void; readonly onKey: () => void }) {
  const keep = (text: string) => {
    if (text.trim() !== name) workspace.update((space) => renameTab(space, tab.id, text));
    onDone();
  };
  return (
    <input
      type="text"
      aria-label="Name of this board"
      defaultValue={name}
      maxLength={40}
      autoFocus
      onFocus={(event) => event.target.select()}
      onBlur={(event) => keep(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' || event.key === 'Escape') onKey();
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') onDone();
      }}
    />
  );
}
