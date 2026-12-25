// What the pill has unfolded into: the places with the search, or the sheet of all keys. There is one, and it belongs to no
// thread, so it is not in the store.
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

export type MenuWhat = 'places' | 'keys';

export interface MenuNow {
  readonly what: MenuWhat;
  /** How wide the pill was when it opened. Nothing under the hand moves to a side while the menu grows out of it. */
  readonly width: number;
  /** A finger has it, and says how far it is open. */
  readonly held: boolean;
  /** The cursor stands in its field. A finger has to ask for that, because a keyboard would come up over the menu. */
  readonly typing: boolean;
}

let now: MenuNow | null = null;
/** What is seen of it: it goes on being drawn until the shape has folded back. */
let drawn: MenuNow | null = null;
/** What had the focus before, and gets it back. */
let from: HTMLElement | null = null;
const listeners = new Set<() => void>();

function set(next: MenuNow | null) {
  if (now === next) return;
  if (!now) from = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  now = next;
  if (next) drawn = next;
  for (const listener of listeners) listener();
}

/** Nothing has to be laid out for this, because nothing has changed yet. */
const widthNow = () => document.querySelector<HTMLElement>('.pill')?.offsetWidth ?? 0;

export const menu = {
  now: () => now,
  drawn: () => drawn,
  /** What `width` would be if it opened at this moment. */
  width: widthNow,
  open(what: MenuWhat, { held = false, typing = true }: { readonly held?: boolean; readonly typing?: boolean } = {}) {
    if (now?.what !== what || now.held !== held || now.typing !== typing) set({ what, width: now?.width ?? widthNow(), held, typing });
  },
  close: () => set(null),
  /** Closes it because nothing was chosen, so whoever was somewhere with the keyboard is there again. */
  leave() {
    const back = from;
    // The bar cannot be reached before it is drawn without the menu over it.
    if (back?.closest('[inert]')) flushSync(menu.close);
    else set(null);
    if (back?.isConnected && !back.closest('[inert]')) back.focus({ preventScroll: true });
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  },
  /** The shape has folded back, so nothing of it is seen any more. */
  folded() {
    if (now || !drawn) return;
    drawn = null;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useMenu = (): MenuNow | null => useSyncExternalStore(menu.subscribe, menu.now, () => null);
export const useDrawnMenu = (): MenuNow | null => useSyncExternalStore(menu.subscribe, menu.drawn, () => null);
