// The keys 1 to 9 for what can be pressed in the sheet, such as the answers on the text box.
import { useEffect, useEffectEvent, useState } from 'react';

import { back } from '../shell/boards/back';
import { menu } from '../shell/fold/menu';
import { isComposing } from '../shell/keymap';

/** How long a number in an empty text box waits for more of it: "10 puzzles", "1.e4", "2100". After that it is an answer. */
const MORE_MS = 500;

type Field = EventTarget & Pick<HTMLInputElement, 'value' | 'type'>;

/** The text box or the field that a key is typed in. A button has a value too. */
function fieldOf(target: EventTarget | null): Field | null {
  const { value, type } = (target ?? {}) as Partial<Field>;
  return typeof value === 'string' && type !== 'button' && type !== 'submit' ? (target as Field) : null;
}

interface Aim {
  /** The place of the one that the key is for. */
  readonly index: number;
  /** The empty field that the number goes into. Null when it can be nothing but an answer. */
  readonly field: Field | null;
}

/** What a key is for: a number while nothing is being typed, and with Alt always. Null for any other key. */
export function aimOf(event: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'target'>, count: number): Aim | null {
  // With Alt some keyboards write another sign, so it goes by the key and not by what it writes.
  const number = Number(/^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1] ?? 0);
  if (number === 0 || number > count || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  const field = event.altKey ? null : fieldOf(event.target);
  return field && field.value !== '' ? null : { index: number - 1, field };
}

/** Whether something lies over the answers: a window, the menu with the search, all the boards, or a page of the library. */
const isCovered = () => menu.now() !== null || back.now() !== null || document.querySelector(':popover-open, dialog[open], [data-sheet="talk"][inert]') !== null;

/**
 * Calls `onPress` with the place of the one a number key is for, while there are any and nothing lies over the page. `typed`
 * says that the number stands in the text box and has to go from there. Returns the one that a number waits for, so that it
 * looks pressed at once.
 */
export function useNumberKeys(labels: readonly string[], onPress: (index: number, typed: boolean) => void): number | null {
  const [aim, setAim] = useState<(Aim & { readonly label: string }) | null>(null);
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || isCovered()) return;
    const found = aimOf(event, labels.length);
    if (!found) return;
    if (found.field) return setAim({ ...found, label: labels[found.index]! });
    event.preventDefault();
    onPress(found.index, false);
  });
  const settle = useEffectEvent((pressed: boolean) => {
    if (!aim) return;
    setAim(null);
    // What is offered, and what stands in the box, can be something else by now.
    if (pressed && labels[aim.index] === aim.label && aim.field?.value === `${aim.index + 1}`) onPress(aim.index, true);
  });
  const some = labels.length > 0;
  useEffect(() => {
    if (!some) return undefined;
    const listen = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, [some]);
  useEffect(() => {
    if (!aim) return undefined;
    const timer = setTimeout(() => settle(true), MORE_MS);
    const onNext = (event: KeyboardEvent) => {
      const pressed = event.key === 'Enter' && !isComposing(event);
      if (pressed) {
        event.preventDefault();
        event.stopPropagation();
      }
      settle(pressed);
    };
    const onPointer = () => settle(false);
    // Before the text box hears of it: Enter there would send the number to the coach.
    document.addEventListener('keydown', onNext, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onNext, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, [aim]);
  return aim?.index ?? null;
}
