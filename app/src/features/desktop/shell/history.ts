// The browser's Back and Forward. Each place one goes to is an entry of its history with an address (store/address.ts), and
// so is each thing that lies over the page (over.ts), so that Back closes it first. The store and what is open are the
// truth: the history follows them, and only a Back or a Forward of the player's own is followed by the store.
import { localId } from '@/lib/ids';

import { over } from '../over';
import { addressOf, goTo, isSame, readAddress, spotOf, START, stepTo, type Spot } from '../store/address';
import { newId, workspace } from '../store/workspace';

interface Entry {
  /** Its number, from the first one of the app. */
  readonly at: number;
  /** How many things lay over the page. */
  readonly over: number;
  /** Null before there is an app: on a first visit. */
  readonly spot: Spot | null;
  /** The place that Back leads to. */
  readonly before: Spot | null;
}

const FIRST: Entry = { at: 0, over: 0, spot: null, before: null };
/** A place that is left again so soon was only gone past, as with a key that is held down. */
const PASSING_MS = 500;
/** The browser says nothing when there is no entry to go to. */
const STUCK_MS = 1000;

const read = (): Entry | null => (window.history.state as { readonly place?: Entry } | null)?.place ?? null;

/** The entry the browser is at. */
let here = FIRST;
/** A move through the history that has not arrived: `quietly` when the page is there already, `on` past a place that is gone. */
let moving: 'quietly' | 'on' | null = null;
let stuck: ReturnType<typeof setTimeout> | undefined;
let settling: ReturnType<typeof setTimeout> | undefined;
let added = Number.NEGATIVE_INFINITY;
/** The app is on show, and not a first visit. */
let following = false;
let returned = false;

/** The place on show was come to by the browser's Back or Forward, and not by something that was pressed on the page. */
export const wentBack = (): boolean => returned;

const address = ({ spot }: Entry) => (spot ? addressOf(spot) : undefined);
const fresh = () => ({ thread: localId('t'), board: newId() });

function write(entry: Entry) {
  here = entry;
  window.history.replaceState({ place: entry }, '', address(entry));
}

function add(entry: Entry) {
  // The entry that the browser made for the page says nothing yet.
  if (!read()) write(here);
  here = entry;
  window.history.pushState({ place: entry }, '', address(entry));
}

function go(steps: number, how: 'quietly' | 'on' = 'quietly') {
  moving = how;
  stuck = setTimeout(() => {
    moving = null;
    here = { ...here, over: 0, before: null };
    settle();
  }, STUCK_MS);
  window.history.go(steps);
}

/** Makes the entry say where the store is. */
function settlePlace() {
  if (moving || !following) return;
  const space = workspace.get();
  const spot = spotOf(space);
  const { at, over: covered, spot: from, before } = here;
  if (from && isSame(from, spot)) {
    if (from.thread !== spot.thread) write({ ...here, spot });
    return;
  }
  returned = false;
  const how = from ? stepTo(from, spot, before, space) : 'replace';
  if (how === 'back') return go(-covered - 1);
  // What led here lay over the page, and its entry becomes that of the new place.
  const spare = covered > 0 && how === 'push' ? 1 : 0;
  if (covered > spare) return go(spare - covered);
  const now = Date.now();
  if (how === 'replace' || now - added < PASSING_MS) return write({ at, over: 0, spot, before });
  added = now;
  if (spare > 0) write({ at, over: 0, spot, before: from });
  else add({ at: at + 1, over: 0, spot, before: from });
}

/** Makes as many entries as there are things over the page. */
function settleOver() {
  if (moving) return;
  if (!read()) write(here);
  const open = over.count();
  if (here.over > open) return go(open - here.over);
  while (here.over < open) add({ ...here, at: here.at + 1, over: here.over + 1 });
}

function settle() {
  settlePlace();
  settleOver();
}

/** One thing often closes as another opens, or leads somewhere, and that is one step. */
function settleSoon() {
  clearTimeout(settling);
  settling = setTimeout(settle, 0);
}

/** The player went back or forward to this place. */
function show(spot: Spot | null, way: number) {
  const there = spot && goTo(workspace.get(), spot, fresh(), Date.now());
  returned = true;
  if (there) workspace.update(() => there);
  // A thread that was deleted is gone past, but never out of the app.
  else if (way !== 0 && here.at + way >= 0) go(way, 'on');
}

function onPopState() {
  const from = here;
  const quietly = moving === 'quietly';
  moving = null;
  clearTimeout(stuck);
  added = Number.NEGATIVE_INFINITY;
  const entry = read();
  if (!entry) {
    // The browser made it by itself, for a "#" at the end of the address.
    write({ ...from, at: from.at + 1, over: 0, before: from.spot });
    over.closeTo(0);
  } else {
    here = entry;
    if (!quietly) {
      over.closeTo(entry.over);
      // Forward to something that lay over the page finds nothing there, and leads back to the page.
      if (following && entry.over <= over.count()) show(entry.spot, Math.sign(entry.at - from.at));
    }
  }
  settle();
}

if (typeof window !== 'undefined' && window.history) {
  here = read() ?? FIRST;
  over.onChange(settleSoon);
  window.addEventListener('popstate', onPopState);
}

/**
 * Somebody is here for the first time, and at no place yet: neither at the one that a link names, nor where whoever was here
 * before them had got to. The app that takes the place of the first visit begins with what they did in it.
 */
export function beginHere() {
  here = { ...here, spot: null, before: null };
  window.history.replaceState({ place: here }, '', '/');
}

/** The app is on show: goes where the address leads, and from then on the history follows. Gives back what ends it. */
export function follow(): () => void {
  const wanted = here.spot ?? readAddress(window.location.pathname);
  following = true;
  if (wanted) workspace.update((space) => goTo(space, wanted, fresh(), Date.now()) ?? goTo(space, START, fresh(), Date.now()) ?? space);
  settlePlace();
  settleSoon();
  const leave = workspace.subscribe(settlePlace);
  return () => {
    leave();
    following = false;
  };
}
