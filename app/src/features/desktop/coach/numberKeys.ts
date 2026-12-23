// The keys 1 to 9 for what can be pressed in the sheet, such as the answers on the text box.
import { useEffect } from 'react';

const isWrittenIn = (target: EventTarget | null) => {
  const text = (target as Partial<HTMLInputElement> | null)?.value;
  return typeof text === 'string' && text !== '';
};

/** Which one a key is for: its number when nothing is being typed, and with Alt always. Null for any other key. */
export function placeOfKey(event: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'target'>, count: number): number | null {
  // With Alt some keyboards write another sign, so it goes by the key and not by what it writes.
  const number = Number(/^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1] ?? 0);
  if (number === 0 || number > count || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  return event.altKey || !isWrittenIn(event.target) ? number - 1 : null;
}

/** Calls `onPress` with the place of the one a number key is for, while there are any and nothing lies over the page. */
export function useNumberKeys(count: number, onPress: (index: number) => void) {
  useEffect(() => {
    if (count === 0) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || document.querySelector(':popover-open, dialog[open]')) return;
      const index = placeOfKey(event, count);
      if (index === null) return;
      event.preventDefault();
      onPress(index);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [count, onPress]);
}
