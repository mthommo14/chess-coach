// The search box over everything: places to go, things to do here, and what can be opened by name.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { api } from '@/api/client';

import { focusComposer } from '../coach/Composer';
import { newChat } from '../coach/turns';
import { flip } from '../board/Controls';
import { openBoard, openGame, openLesson, openSet, startNewGame } from '../drive/actions';
import { dayText, OUTCOME } from '../format';
import { useNewestGames } from '../games';
import { Icon, type IconName } from '../Icon';
import { useResource } from '../resource';
import { colorName } from '../store/model';
import { workspace } from '../store/workspace';
import { PLACES, visit } from './places';

const SHOWN = 6;

interface Found {
  readonly id: string;
  readonly group: string;
  readonly icon: IconName;
  readonly name: string;
  readonly more?: string;
  readonly hotkey?: string;
  readonly run: () => void;
}

const DO: readonly Omit<Found, 'id' | 'group'>[] = [
  { icon: 'plus', name: 'New board', run: openBoard },
  { icon: 'arrow-down-up', name: 'Turn the board round', hotkey: 'F', run: () => workspace.change(flip) },
  { icon: 'message-square', name: 'Ask the coach', hotkey: '/', run: () => requestAnimationFrame(focusComposer) },
  { icon: 'square-pen', name: 'New chat', run: () => newChat(workspace.active().id) },
  { icon: 'palette', name: 'Appearance', run: () => visit('appearance') },
];

/** Mounted while it is open. */
export function Search({ onClose }: { readonly onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [at, setAt] = useState(0);
  const games = useNewestGames();
  const sets = useResource('sets', () => api.puzzleSets()).data ?? [];
  const lessons = useResource('lessons', () => api.lessons()).data ?? [];
  useEffect(() => dialog.current?.showModal(), []);

  const wanted = typed.trim().toLowerCase();
  const has = (...texts: (string | null)[]) => texts.some((text) => text?.toLowerCase().includes(wanted));
  const things = workspace.active().subject.kind === 'play' ? [...DO, { icon: 'rotate-ccw' as const, name: 'New game', run: startNewGame }] : DO;
  const rows: Found[] = [
    ...PLACES.filter((place) => has(place.label)).map((place) => ({ id: place.label, group: 'Go to', icon: place.icon, name: place.label, run: () => visit(place.view) })),
    ...things.filter((one) => has(one.name)).map((one) => ({ ...one, id: one.name, group: 'Do' })),
    ...(wanted
      ? [
          ...lessons.filter((one) => has(one.opening.name)).slice(0, SHOWN).map((one) => ({ id: one.id, group: 'Lessons', icon: 'book-open' as const, name: one.opening.name, more: colorName(one.side), run: () => openLesson(one) })),
          ...sets.filter((one) => has(one.title)).slice(0, SHOWN).map((one) => ({ id: one.id, group: 'Puzzle sets', icon: 'puzzle' as const, name: one.title, more: `${one.attempted} / ${one.count}`, run: () => openSet(one.id) })),
          ...(games.data?.games ?? []).filter((one) => has(one.opponent, one.opening)).slice(0, SHOWN).map((one) => ({
            id: one.id,
            group: 'Games',
            icon: 'library' as const,
            name: [one.opponent, one.opening?.split(':')[0]].filter(Boolean).join(', '),
            more: `${OUTCOME[one.outcome]}, ${dayText(one.ended_at)}`,
            run: () => openGame(one),
          })),
        ]
      : []),
  ];
  const on = Math.min(at, rows.length - 1);
  const choose = (row: Found | undefined) => {
    if (!row) return;
    dialog.current?.close();
    row.run();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const to = { ArrowDown: on + 1, ArrowUp: on - 1 }[event.key];
    // The text box is the only stop in here: the arrow keys move through what was found.
    if (event.key === 'Enter') choose(rows[on]);
    else if (to !== undefined && rows.length > 0) {
      const next = (to + rows.length) % rows.length;
      setAt(next);
      dialog.current?.querySelector(`#found-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key !== 'Tab') return;
    event.preventDefault();
  };
  const onPointerDown = (event: PointerEvent<HTMLDialogElement>) => {
    // A press on the ground around it lands on the dialog itself.
    const box = event.currentTarget.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (event.target === event.currentTarget && !inside) event.currentTarget.close();
  };
  return (
    <dialog ref={dialog} className="search" aria-label="Search" onClose={onClose} onPointerDown={onPointerDown}>
      <label>
        <Icon name="search" />
        <input
          type="text"
          role="combobox"
          aria-expanded
          aria-controls="found"
          aria-activedescendant={rows.length > 0 ? `found-${on}` : undefined}
          aria-label="Search"
          placeholder="Search"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
        />
        <kbd>Esc</kbd>
      </label>
      <div id="found" role="listbox" aria-label="Found">
        {rows.map((row, index) => (
          <FoundRow key={`${row.group}:${row.id}`} row={row} index={index} on={index === on} first={rows[index - 1]?.group !== row.group} choose={() => choose(row)} />
        ))}
        {rows.length === 0 ? <small role="status">{games.loading && !games.data ? 'Searching…' : 'Nothing found'}</small> : null}
      </div>
    </dialog>
  );
}

function FoundRow(props: { readonly row: Found; readonly index: number; readonly on: boolean; readonly first: boolean; readonly choose: () => void }) {
  const { row } = props;
  return (
    <>
      {props.first ? <small aria-hidden>{row.group}</small> : null}
      <button type="button" id={`found-${props.index}`} role="option" aria-selected={props.on} tabIndex={-1} onClick={props.choose}>
        <Icon name={row.icon} />
        <span className="clip">{row.name}</span>
        {row.more ? <small>{row.more}</small> : null}
        {row.hotkey ? <kbd>{row.hotkey}</kbd> : null}
      </button>
    </>
  );
}
