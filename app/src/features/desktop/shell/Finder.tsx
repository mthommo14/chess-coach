// The menu of the pill as it looks: one field, and over it the places, or what was found for the words in it. Search.tsx
// gives it both.
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';

import { Icon } from '../Icon';
import { HOW_MENU } from '../library/teach';
import { SmallBoard } from '../Mini';
import { bestOf, isSentence, signOf, type Found, type Goal, type Group } from './find';
import { isComposing } from './keymap';
import { fieldWords, type Goes } from './places';

/** What stands beside the places and under them, before anything is typed. */
export interface AtRest {
  /** The place that is open. */
  readonly here: Goes | null;
  /** A picture of where a place leads. */
  readonly picture: (goes: Goes) => ReactNode;
  readonly foot: ReactNode;
}

export function Finder({ typed, words = fieldWords(false), found, searching, typing = true, rest, onType, onMore, onMean, onGo }: {
  readonly typed: string;
  /** What the field says while it is empty. */
  readonly words?: string;
  readonly found: readonly Found[];
  /** The server has not answered yet. */
  readonly searching: boolean;
  /** The cursor stands in the field from the beginning. */
  readonly typing?: boolean;
  readonly rest?: AtRest;
  readonly onType: (typed: string) => void;
  /** Everything of one kind is to be listed. */
  readonly onMore: (group: Group) => void;
  /** This one is pointed at, or stands first for the words that are typed. */
  readonly onMean?: (row: Found | null, byKey: boolean) => void;
  /** `at` is the row, when it was pressed. */
  readonly onGo: (goal: Goal, byKey: boolean, at?: Element) => void;
}) {
  /** The row that was chosen. It stays chosen when the server's answer puts others above it. */
  const [chosen, setChosen] = useState<{ readonly id: string; readonly byKey: boolean } | null>(null);
  const at = found.findIndex((one) => one.id === chosen?.id);
  const on = at < 0 ? bestOf(typed, found) : at;
  const best = found[on];
  const empty = typed.trim() === '';
  const nothing = !empty && !searching && found.every((one) => one.goal.do === 'ask');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (typing) field.current?.focus({ preventScroll: true });
  }, [typing]);
  /** Enter was pressed with no row chosen, while the best one was still of the words before. The best one is taken when both searches have answered what is typed now. */
  const early = useRef(false);

  const go = (row: Found | undefined, byKey: boolean, pressed?: Element) => {
    if (!row) return;
    // How a lesson should go is asked at its row, so by key that is pressed as by hand.
    if (row.goal.do === 'teach' && !pressed) return document.getElementById(`found-${found.indexOf(row)}`)?.click();
    if (row.goal.do !== 'more') return onGo(row.goal, byKey, pressed);
    // The first of the rest is in the place of the row that was pressed, and the hand is still there.
    setChosen({ id: row.goal.next, byKey: false });
    onMore(row.goal.group);
    if (byKey || typing) field.current?.focus({ preventScroll: true });
  };
  /** Nobody else knows the words yet, and they are no question: what the server finds goes before asking the coach. */
  const unsure = searching && best?.goal.do === 'ask' && !isSentence(typed.trim());
  const arrived = useEffectEvent(() => {
    if (!early.current || searching || best?.old) return;
    early.current = false;
    go(best, true);
  });
  useEffect(() => arrived(), [found, searching]);
  const meant = useEffectEvent(() => onMean?.(best ?? null, chosen?.byKey ?? true));
  useEffect(() => meant(), [best?.id]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposing(event.nativeEvent)) return;
    // The field is the only stop among them: the arrow keys move through what was found.
    const to = { ArrowDown: on + 1, ArrowUp: on < 0 ? -1 : on - 1 }[event.key];
    if (event.key === 'Enter') {
      // Once for each press: held down, it would go on in whatever has the focus when this has closed.
      if (event.repeat) return event.preventDefault();
      // A row that was chosen is taken for what it says. Without a choice, Enter waits for the answer to what is typed.
      if (at < 0 && (best?.old || unsure)) early.current = true;
      else go(best, true);
    } else if (to !== undefined && found.length > 0) {
      const next = (to + found.length) % found.length;
      setChosen({ id: found[next]!.id, byKey: true });
      document.getElementById(`found-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else return;
    event.preventDefault();
  };
  const option = (row: Found, index: number) => ({
    id: `found-${index}`,
    role: 'option',
    'aria-selected': index === on,
    tabIndex: -1,
    // A list that changes under a pointer that rests was not pointed at, and a finger points at nothing before it presses.
    onPointerMove: ({ pointerType, movementX, movementY }: PointerEvent) => {
      if (row.id !== chosen?.id && pointerType !== 'touch' && (movementX !== 0 || movementY !== 0)) setChosen({ id: row.id, byKey: false });
    },
    popoverTarget: row.goal.do === 'teach' ? HOW_MENU : undefined,
    onClick: (event: MouseEvent) => go(row, false, event.currentTarget),
  });
  const placeOf = ({ goal }: Found): Goes | null => (goal.do === 'visit' ? goal.view : goal.do === 'begin' ? 'play' : null);
  const pictured = (empty && best && placeOf(best)) || (rest?.here && rest.here !== 'you' ? rest.here : 'games');

  return (
    <>
      <div className="field">
        <input
          type="text"
          role="combobox"
          aria-expanded
          aria-controls="found"
          aria-activedescendant={on >= 0 ? `found-${on}` : undefined}
          aria-label={words}
          placeholder={words}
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
        {empty ? null : (
          <button type="button" className="ib" aria-label="Clear" data-tip="Clear" onClick={() => {
            onType('');
            setChosen(null);
            field.current?.focus();
          }}>
            <Icon name="x" />
          </button>
        )}
      </div>
      {empty ? (
        <div className="menu-places">
          <div id="found" role="listbox" aria-label="Places">
            {found.map((row, index) => (
              <button key={row.id} type="button" className={`place${index === on ? ' on' : ''}`} aria-current={(rest?.here && placeOf(row) === rest.here) || undefined} {...option(row, index)}>
                <span>{row.title}</span>
                {row.hotkey ? <kbd aria-hidden>{row.hotkey}</kbd> : null}
              </button>
            ))}
          </div>
          {/* Whoever points at the picture means where it leads. The row beside it says the same to the keyboard. */}
          <div className="pictured" onClick={() => go(found.find((row) => placeOf(row) === pictured), false)}>{rest?.picture(pictured)}</div>
        </div>
      ) : (
        // It scrolls, and a browser gives what scrolls a stop of its own.
        <div id="found" className="finds" role="listbox" aria-label="Found" aria-busy={searching} tabIndex={-1}>
          {nothing ? <p className="nothing" role="status">Nothing by that name.</p> : null}
          {/* The kinds stand in the order in which they were found, so that the best row is the first. */}
          {[...new Set(found.map(({ group }) => group))].map((group) => (
            <div key={group} role="group" aria-label={group}>
              <h2 aria-hidden>{group}</h2>
              {found.map((row, index) => (row.group === group ? <Hit key={row.id} row={row} on={index === on} option={option(row, index)} /> : null))}
            </div>
          ))}
        </div>
      )}
      {empty ? rest?.foot : null}
    </>
  );
}

/** Each has something at the left, so that all the words begin in one line. */
function Hit({ row, on, option }: { readonly row: Found; readonly on: boolean; readonly option: object }) {
  const more = row.goal.do === 'more';
  return (
    <button type="button" className={`row${on ? ' on' : ''}${more ? ' rest' : ''}`} data-thread={row.color ?? undefined} {...option}>
      {row.fen ? <SmallBoard size={40} fen={row.fen} flip={row.flip} /> : <span className="sign">{more ? null : <Icon name={signOf(row)} />}</span>}
      <span className="grow">
        <b className="clip">{row.title}</b>
        {row.detail ? <small className="clip">{row.detail}</small> : null}
      </span>
      {row.hotkey ? <kbd>{row.hotkey}</kbd> : on ? <kbd aria-hidden>Enter</kbd> : null}
    </button>
  );
}
