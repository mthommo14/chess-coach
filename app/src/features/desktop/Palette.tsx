// The search box over everything: places to go, things to do here, and recent games.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { api } from '@/api/client';

import { commandsNow, isListed, type Command } from './commands';
import { familyOf, OUTCOME, whenText } from './format';
import { Icon, type IconName } from './Icon';
import { PLACES } from './places';
import { useResource } from './resource';
import { navigate } from './route';

/** How far back the games are searched: as many as the API gives at once. */
const GAMES = 100;
const SHOWN = 7;

interface Row {
  readonly id: string;
  readonly group: string;
  readonly icon: IconName;
  readonly name: string;
  readonly more?: string;
  readonly hotkey?: string;
  readonly run: () => void;
}

/** Mounted while it is open. */
export function Palette({ onClose }: { readonly onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [at, setAt] = useState(0);
  // What the screen behind offers, as it was when this opened.
  const [commands] = useState<readonly Command[]>(() => commandsNow().filter((command) => isListed(command) && command.key !== 'Ctrl K'));
  const games = useResource('games:search', () => api.games({ limit: GAMES }));
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const wanted = typed.trim().toLowerCase();
  const has = (...texts: (string | null | undefined)[]) => texts.some((text) => text?.toLowerCase().includes(wanted));
  const rows: Row[] = [
    ...PLACES.filter((place) => has(place.label)).map((place) => ({
      id: place.view, group: 'Go to', icon: place.icon, name: place.label, run: () => navigate({ view: place.view }),
    })),
    ...commands.filter((command) => has(command.name)).map((command) => ({
      id: command.name, group: 'Do', icon: command.icon, name: command.name, hotkey: command.key, run: command.run,
    })),
    ...(wanted ? (games.data?.games ?? []) : [])
      .filter((game) => has(game.opponent, game.opening))
      .slice(0, SHOWN)
      .map((game) => ({
        id: game.id,
        group: 'Games',
        icon: 'library' as const,
        name: `${game.opponent}${game.opening ? `, ${familyOf(game.opening)}` : ''}`,
        more: `${OUTCOME[game.outcome]}, ${whenText(game.ended_at)}`,
        run: () => navigate({ view: 'review', game: game.id }),
      })),
  ];
  const on = Math.min(at, rows.length - 1);
  const choose = (row: Row | undefined) => {
    if (!row) return;
    dialog.current?.close();
    row.run();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const to = { ArrowDown: on + 1, ArrowUp: on - 1 }[event.key];
    // The text box is the only stop in here: the arrow keys move through the results.
    if (event.key === 'Tab') return event.preventDefault();
    if (event.key === 'Enter') choose(rows[on]);
    else if (to !== undefined && rows.length > 0) {
      const next = (to + rows.length) % rows.length;
      setAt(next);
      dialog.current?.querySelector(`#found-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else return;
    event.preventDefault();
  };
  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label="Search"
      onClose={onClose}
      // A press on the ground around it lands on the dialog itself.
      onPointerDown={(event) => {
        if (event.target === dialog.current && !inside(dialog.current, event)) dialog.current.close();
      }}
    >
      <div className="palette-field row">
        <Icon name="search" />
        <input
          type="text"
          role="combobox"
          aria-expanded
          aria-controls="found"
          aria-activedescendant={rows.length > 0 ? `found-${on}` : undefined}
          aria-label="Search games and commands"
          placeholder="Search games and commands"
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
      </div>
      <div className="results" id="found" role="listbox" aria-label="Results">
        {rows.map((row, index) => (
          <Found key={`${row.group}:${row.id}`} row={row} index={index} on={index === on} first={rows[index - 1]?.group !== row.group} choose={() => choose(row)} />
        ))}
        {rows.length === 0 ? <small role="status">{games.data || !games.loading ? `Nothing found. Games are searched by opponent and opening, the last ${GAMES} of them.` : 'Searching your games'}</small> : null}
      </div>
    </dialog>
  );
}

function inside(box: Element, event: { readonly clientX: number; readonly clientY: number }) {
  const at = box.getBoundingClientRect();
  return event.clientX >= at.left && event.clientX <= at.right && event.clientY >= at.top && event.clientY <= at.bottom;
}

function Found(props: { readonly row: Row; readonly index: number; readonly on: boolean; readonly first: boolean; readonly choose: () => void }) {
  const { row } = props;
  return (
    <>
      {props.first ? <small aria-hidden>{row.group}</small> : null}
      <button type="button" id={`found-${props.index}`} role="option" aria-selected={props.on} tabIndex={-1} onClick={props.choose}>
        <Icon name={row.icon} />
        <span className="clip">{row.name}</span>
        {row.more ? <small>{row.more}</small> : null}
        {row.hotkey ? <kbd className="push">{row.hotkey}</kbd> : null}
      </button>
    </>
  );
}
