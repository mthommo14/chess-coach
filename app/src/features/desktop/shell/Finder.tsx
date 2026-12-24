// The search as it looks: one field and one list. Search.tsx gives it what was found.
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from 'react';

import { Icon } from '../Icon';
import { Mini } from '../Mini';
import { bestOf, isSentence, type Found, type Goal, type Group } from './find';
import { isComposing } from './keymap';
import { closeOver, Over } from './Over';

export function Finder({ typed, found, searching, onType, onMore, onGo, onClose }: {
  readonly typed: string;
  readonly found: readonly Found[];
  /** The server has not answered yet. */
  readonly searching: boolean;
  readonly onType: (typed: string) => void;
  /** Everything of one kind is to be listed. */
  readonly onMore: (group: Group) => void;
  readonly onGo: (goal: Goal) => void;
  readonly onClose: () => void;
}) {
  /** The row that was chosen. It stays chosen when the server's answer puts others above it. */
  const [chosen, setChosen] = useState<string | null>(null);
  const at = found.findIndex((one) => one.id === chosen);
  const on = at < 0 ? bestOf(typed, found) : at;
  const nothing = typed.trim() !== '' && !searching && found.every((one) => one.goal.do === 'ask');
  const field = useRef<HTMLInputElement>(null);
  /** Enter was pressed with no row chosen, while the best one was still of the words before. The best one is taken when both searches have answered what is typed now. */
  const early = useRef(false);
  const go = (row: Found | undefined, from: Element | null) => {
    if (!row || !from) return;
    if (row.goal.do === 'more') {
      // The first of the rest is in the place of the row that was pressed, and the hand is still there.
      setChosen(row.goal.next);
      onMore(row.goal.group);
      field.current?.focus();
      return;
    }
    closeOver({ currentTarget: from });
    onGo(row.goal);
  };
  const best = found[on];
  /** Nobody else knows the words yet, and they are no question: what the server finds goes before asking the coach. */
  const unsure = searching && best?.goal.do === 'ask' && !isSentence(typed.trim());
  const arrived = useEffectEvent(() => {
    if (!early.current || searching || best?.old) return;
    early.current = false;
    go(best, field.current);
  });
  useEffect(() => arrived(), [found, searching]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposing(event.nativeEvent)) return;
    // The field is the only stop in here: the arrow keys move through what was found.
    const to = { ArrowDown: on + 1, ArrowUp: on - 1 }[event.key];
    if (event.key === 'Enter') {
      // Once for each press: held down, it would go on in whatever has the focus when this has closed.
      if (event.repeat) return event.preventDefault();
      // A row that was chosen is taken for what it says. Without a choice, Enter waits for the answer to what is typed.
      if (at < 0 && (best?.old || unsure)) early.current = true;
      else go(best, event.currentTarget);
    } else if (to !== undefined && found.length > 0) {
      const next = (to + found.length) % found.length;
      setChosen(found[next]!.id);
      document.getElementById(`found-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key !== 'Tab') return;
    event.preventDefault();
  };
  return (
    <Over label="Search" className="finder" onClose={onClose}>
      <div className="ask-for">
        <Icon name="search" size={18} />
        <input
          type="text"
          role="combobox"
          aria-expanded={found.length > 0}
          aria-controls="found"
          aria-activedescendant={found.length > 0 ? `found-${on}` : undefined}
          aria-label="Search"
          placeholder="Search, or say what to do"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          ref={field}
          value={typed}
          onChange={(event) => {
            early.current = false;
            onType(event.target.value);
            setChosen(null);
          }}
          onKeyDown={onKeyDown}
        />
        <kbd>Esc</kbd>
        <button type="button" className="ib" aria-label="Close" onClick={closeOver}>
          <Icon name="x" size={18} />
        </button>
      </div>
      {nothing ? <p className="nothing" role="status">Nothing by that name.</p> : null}
      <div id="found" className="finds" role="listbox" aria-label="Found" aria-busy={searching}>
        {/* The kinds stand in the order in which they were found, so that the best row is the first. */}
        {[...new Set(found.map(({ group }) => group))].map((group) => {
          const rows = found.map((row, index) => ({ row, index })).filter(({ row }) => row.group === group);
          return (
            <div key={group} role="group" aria-label={group}>
              <h2 aria-hidden>{group}</h2>
              {rows.map(({ row, index }) => (
                <button
                  key={row.id}
                  type="button"
                  id={`found-${index}`}
                  role="option"
                  className={`row${index === on ? ' on' : ''}${row.goal.do === 'more' ? ' rest' : ''}`}
                  aria-selected={index === on}
                  tabIndex={-1}
                  data-thread={row.color}
                  onPointerMove={() => index !== on && setChosen(row.id)}
                  onClick={(event) => go(row, event.currentTarget)}
                >
                  {row.fen ? <Mini fen={row.fen} flip={row.flip} grey={!row.color} /> : null}
                  <span className="grow">
                    <b className="clip">{row.title}</b>
                    {row.detail ? <small className="clip">{row.detail}</small> : null}
                  </span>
                  {row.hotkey ? <kbd>{row.hotkey}</kbd> : index === on ? <kbd>Enter</kbd> : null}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </Over>
  );
}
