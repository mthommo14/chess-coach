// The size of the window, and how much of it a phone's keyboard leaves.
import { useSyncExternalStore } from 'react';

export interface Viewport {
  readonly width: number;
  readonly height: number;
  /** What the keyboard leaves to see, and how far down the page that has been pushed; null while there is none. */
  readonly above: { readonly height: number; readonly top: number } | null;
}

/** Less than this is a browser's own bar coming and going. */
const KEYBOARD_LEAST = 120;

function measure(): Viewport {
  const { innerWidth: width, innerHeight: height, visualViewport: seen } = window;
  // A page that is zoomed in is smaller to see too, with no keyboard.
  const open = seen !== null && seen.scale <= 1.01 && height - seen.height > KEYBOARD_LEAST;
  return { width, height, above: open ? { height: Math.round(seen.height), top: Math.round(seen.offsetTop) } : null };
}

/** For what lies over the page: `dvh` does not know of the keyboard, and a list under it cannot be scrolled into sight. */
const tellStyles = ({ height, above }: Viewport) => document.documentElement.style.setProperty('--seen', `${above?.height ?? height}px`);

let now: Viewport | null = null;
const read = () => (now ??= measure());
const listeners = new Set<() => void>();

function update() {
  const next = measure();
  const last = read();
  if (last.width === next.width && last.height === next.height && last.above?.height === next.above?.height && last.above?.top === next.above?.top) return;
  now = next;
  tellStyles(next);
  for (const listener of listeners) listener();
}

/** The page and a window over it can both ask, so one of them hears for all. */
export function onViewport(listener: () => void) {
  if (listeners.size === 0) {
    // It can have changed before anything was listening.
    now = null;
    tellStyles(read());
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener('resize', update);
    window.visualViewport?.removeEventListener('resize', update);
    window.visualViewport?.removeEventListener('scroll', update);
  };
}

const NOWHERE: Viewport = { width: 1440, height: 900, above: null };
export const useViewport = (): Viewport => useSyncExternalStore(onViewport, read, () => NOWHERE);
