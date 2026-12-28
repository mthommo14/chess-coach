// The size of the window, and how much of it a phone's keyboard leaves.
import { useSyncExternalStore } from 'react';

import { holdOf, tallOf, type Hold, type Safe } from '../geometry';

interface Viewport {
  readonly width: number;
  readonly height: number;
  readonly safe: Safe;
  /** What the keyboard leaves to see, and how far down the page that has been pushed; null while there is none. */
  readonly above: { readonly height: number; readonly top: number } | null;
}

/** Less than this is a browser's own bar coming and going. */
const KEYBOARD_LEAST = 120;

function measure(): Viewport {
  const { innerWidth: width, innerHeight: height, visualViewport: seen } = window;
  const page = document.documentElement;
  const tall = tallOf({ width, height });
  page.toggleAttribute('data-scrolls', tall > height);
  // The bar of the page takes some of its width, and the browser leaves over the keyboard what is typed in.
  if (tall > height) return { width: page.clientWidth, height: tall, safe: safeNow(), above: null };
  // A page that is zoomed in is smaller to see too, with no keyboard.
  const open = seen !== null && seen.scale <= 1.01 && height - seen.height > KEYBOARD_LEAST;
  return { width, height, safe: safeNow(), above: open ? { height: Math.round(seen.height), top: Math.round(seen.offsetTop) } : null };
}

/** Only the styles can ask the browser for it, and `tokens.css` does. */
function safeNow(): Safe {
  const told = getComputedStyle(document.documentElement).getPropertyValue('--safe').trim().split(/\s+/);
  const [top = 0, right = 0, bottom = 0, left = 0] = told.map((one) => parseFloat(one) || 0);
  return { top, right, bottom, left };
}

/** For what lies over the page: `dvh` does not know of the keyboard, and a list under it cannot be scrolled into sight. */
const tellStyles = ({ height, above }: Viewport) => document.documentElement.style.setProperty('--seen', `${above?.height ?? height}px`);

let now: Viewport | null = null;
export const viewportNow = (): Viewport => (now ??= measure());
const listeners = new Set<() => void>();

const numbers = ({ width, height, safe, above }: Viewport) => [width, height, above?.height, above?.top, safe.top, safe.right, safe.bottom, safe.left].join(' ');

/**
 * Whether the rest has to be asked at once with a new size: the glass or a keyboard keeps some of the window already, it is
 * turned, which is how a phone comes to keep some, or the page scrolls or is about to.
 */
function isAsked({ width, height, safe, above }: Viewport, next: { readonly width: number; readonly height: number }): boolean {
  const keeps = above !== null || safe.top + safe.right + safe.bottom + safe.left > 0;
  const turned = width > height !== next.width > next.height;
  return keeps || turned || tallOf(next) > next.height || document.documentElement.hasAttribute('data-scrolls');
}

/** The frame in which the rest is asked of a window whose size is known already. */
let later = 0;

/**
 * To ask how much of the window is free makes the browser lay the page out for it at once, with everything where it was in the
 * window before, only to do it again when all of it has its new place. So while a window is pulled its size is enough, and the
 * rest is asked two frames after that, when the page is laid out anyway.
 */
function nextOf(was: Viewport): Viewport {
  const { innerWidth: width, innerHeight: height } = window;
  const same = width === was.width && height === was.height;
  // The browser tells of one size twice, for the window and for what is seen of it.
  if (same && later) return was;
  if (same || isAsked(was, { width, height })) return measure();
  cancelAnimationFrame(later);
  later = requestAnimationFrame(() => {
    later = requestAnimationFrame(() => {
      later = 0;
      update();
    });
  });
  return { ...was, width, height };
}

function update() {
  const was = viewportNow();
  const next = nextOf(was);
  if (numbers(was) === numbers(next)) return;
  now = next;
  tellStyles(next);
  for (const listener of listeners) listener();
}

/** The page and a window over it can both ask, so one of them hears for all. */
export function onViewport(listener: () => void) {
  if (listeners.size === 0) {
    // It can have changed before anything was listening.
    now = null;
    tellStyles(viewportNow());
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
    if (later) cancelAnimationFrame(later);
    later = 0;
  };
}

const NOWHERE: Viewport = { width: 1440, height: 900, safe: { top: 0, right: 0, bottom: 0, left: 0 }, above: null };
export const useViewport = (): Viewport => useSyncExternalStore(onViewport, viewportNow, () => NOWHERE);
/** For who asks no more than this, and is not drawn again for each width then. */
export const useHold = (): Hold => useSyncExternalStore(onViewport, () => holdOf(viewportNow()), () => holdOf(NOWHERE));
export const useNarrower = (than: number): boolean => useSyncExternalStore(onViewport, () => viewportNow().width < than, () => NOWHERE.width < than);
