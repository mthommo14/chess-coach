// The one shape of the app: the pill unfolds into its menu, the menu into a page of the library, and both fold back the same
// way. React says what is open, and here the shape goes there from wherever it is seen, so it can be turned round at any
// moment. Two layers make it: the ebony one with the menu lies over the board, and the page lies under it. On the way from
// one to the other they have the same edge and the ebony goes, so there is one shape in every frame.
import { useLayoutEffect, type RefCallback } from 'react';

import type { Plan, Rect } from '../../geometry';
import type { LibraryView } from '../../store/model';
import { DRAWER, isStill, LAY_MS } from '../table/pace';
import { thing } from '../table/things';
import { isSame } from '../table/way';
import { barSeen } from './grow';
import { barBox, menuBox, pageBox } from './measure';
import { menu, type MenuNow } from './menu';
import { makeShape, type Box, type Pace, type Shape } from './shape';

/**
 * The pill grows into the menu, and a menu folds back. `tokens.css` has the same times. Where the pill itself goes to
 * another place meanwhile, to a page or back, the shape goes as it does: ahead of it, the pill would be seen beside it.
 */
const UNFOLD: Pace = { ms: 200, ease: 'cubic-bezier(0.2, 0.9, 0.25, 1.02)' };
const FOLD_MENU: Pace = { ms: 180, ease: DRAWER };
const WITH_PILL: Pace = { ms: LAY_MS, ease: DRAWER };
/**
 * The words of the menu come and go, and are gone before those of a page can be read under them. The ebony lifts from the
 * page and the board, so that no part of the window changes from one frame to the next. A page that folds stays paper while
 * it is large, or the whole window would be dark for a moment, and is ebony before it is so small that the pill would be seen
 * in it as a second thing.
 */
const WORDS_MS = 110;
const AWAY_MS = 50;
const TO_PAPER_MS = 120;
const STAYS_PAPER_MS = 50;
const TO_EBONY_MS = 80;

interface State {
  readonly plan: Plan;
  readonly page: LibraryView | null;
  readonly menu: MenuNow | null;
}

/** A page with its shape. When React has taken it away it is seen for as long as it folds, just as it was. */
interface Leaf {
  readonly node: HTMLElement;
  readonly shape: Shape;
  /** Where it lies, which is what its shape is cut out of. */
  place: Rect | null;
  /** Puts it back on the table as something that is only looked at. */
  readonly keep: () => void;
}

let before: State | null = null;
/** The page that is open, the one that React has taken away just now, and the one that still folds or lies under a new one. */
let leaf: Leaf | null = null;
let gone: Leaf | null = null;
let left: Leaf | null = null;

const parts: { words: HTMLElement | null; ebony: HTMLElement | null; shadow: HTMLElement | null } = { words: null, ebony: null, shadow: null };
let ebony: Shape | null = null;

// ---------- light and dark ----------

const fading = new WeakMap<HTMLElement, Animation>();
const isFading = (node: HTMLElement) => fading.get(node)?.playState === 'running';

/** From how it is seen now, or from what is said, and after so long. Nothing else on the page writes these. */
function fade(node: HTMLElement | null, to: 0 | 1, ms: number, from?: string, delay = 0) {
  if (!node) return;
  const seen = from ?? (isFading(node) ? getComputedStyle(node).opacity : node.style.opacity || '1');
  fading.get(node)?.cancel();
  node.style.opacity = String(to);
  if (ms > 0 && node.animate && Number(seen) !== to) fading.set(node, node.animate([{ opacity: seen }, { opacity: to }], { delay, duration: ms, easing: 'linear', fill: 'backwards' }));
}

const isSeen = (node: HTMLElement | null) => node?.hasAttribute('data-seen') ?? false;
const see = (yes: boolean, ...nodes: readonly (HTMLElement | null)[]) => nodes.forEach((node) => node?.toggleAttribute('data-seen', yes));
/** The ebony that a page takes on while it folds. */
const duskOf = ({ node }: Leaf) => node.querySelector<HTMLElement>(':scope > .dusk');

// ---------- the parts ----------

function drop(one: Leaf | null) {
  one?.shape.from({ x: 0, y: 0, w: 0, h: 0, top: 0, foot: 0 });
  one?.node.remove();
  if (left === one) left = null;
}

/** The ebony has become a page, or has folded back into the pill. */
function ebonyArrived() {
  if (before?.menu) return;
  see(false, parts.words, parts.ebony);
  menu.folded();
}

function leafArrived(one: Leaf) {
  if (one === left) {
    drop(one);
    if (leaf?.shape.isGoing()) return;
  } else {
    one.shape.whole();
    // The one before lay under it until now.
    drop(left);
  }
  see(false, parts.shadow);
}

const partRef = (name: keyof typeof parts): RefCallback<HTMLElement> => (node) => {
  parts[name] = node;
  if (name !== 'words') return;
  ebony = node && makeShape(node, () => parts.ebony, ebonyArrived);
};

/** Make an element one of the three that are always there: the words of the menu, the ebony under them, and the shadow of a page. */
export const wordsRef = partRef('words');
export const ebonyRef = partRef('ebony');
export const shadowRef = partRef('shadow');

const placeOnTable = thing('leaf');

/** Makes an element the page that is open. */
export const leafRef: RefCallback<HTMLElement> = (node) => {
  if (!node) return undefined;
  const end = placeOnTable(node);
  // Where somebody was reading is lost with an element that is taken away, so it is written down as they go.
  const scrolled = new Map<Element, number>();
  const heard = new AbortController();
  node.addEventListener('scroll', ({ target }) => target instanceof Element && scrolled.set(target, target.scrollTop), { capture: true, passive: true, signal: heard.signal });
  let words: Node | null = null;
  const one: Leaf = {
    node,
    shape: makeShape(node, () => parts.shadow, () => leafArrived(one)),
    place: null,
    keep() {
      node.inert = true;
      node.dataset.left = '';
      node.setAttribute('aria-hidden', 'true');
      const under = node.querySelector(':scope > .under-board');
      if (words && under) under.replaceWith(words);
      parts.shadow?.after(node);
      for (const [target, top] of scrolled) target.scrollTop = top;
    },
  };
  leaf = one;
  return () => {
    heard.abort();
    if (typeof end === 'function') end();
    // The page wrote these into a place of its own, and React takes them out of there one by one.
    words = node.querySelector(':scope > .under-board')?.cloneNode(true) ?? null;
    gone = one;
    if (leaf === one) leaf = null;
  };
};

// ---------- where it goes ----------

const windowOf = ({ frame: { width, height } }: Plan): Rect => ({ x: 0, y: 0, w: width, h: height });

/** The menu comes, goes or stays. */
function layMenu({ plan, menu: now }: State, from: State | null, still: boolean) {
  const was = from?.menu ?? null;
  const bar = barBox(plan, (now ?? was)?.width);
  if (!ebony || !bar) return;
  if (!now) {
    fade(parts.words, 0, still ? 0 : WORDS_MS);
    const [here, there] = [from?.plan.things.pill, plan.things.pill];
    const stays = !here || !there || isSame(here, there);
    return ebony.lay(bar, windowOf(plan), still ? null : stays ? FOLD_MENU : WITH_PILL);
  }
  const to = menuBox(plan, now);
  if (!to) return;
  if (was) {
    // A finger has let go of it, another sheet has come, or the pill lies somewhere else now.
    const moves = was.held || was.what !== now.what || ebony.isGoing();
    if (!now.held) ebony.lay(to, windowOf(plan), moves && !still ? FOLD_MENU : null);
    return;
  }
  const fresh = !isSeen(parts.ebony);
  if (fresh) ebony.from(bar);
  see(true, parts.ebony, parts.words);
  // A page that still folds is ebony there already.
  fade(parts.ebony, 1, fresh || still || left ? 0 : WORDS_MS);
  fade(parts.words, 1, still ? 0 : WORDS_MS, fresh ? '0' : undefined);
  // A finger says itself how far, and may have caught it on its way back.
  if (!now.held) ebony.lay(to, windowOf(plan), still ? null : UNFOLD);
  else if (fresh) ebony.lay(bar, windowOf(plan));
}

/** The page grows out of whatever the shape is now. */
function openPage(plan: Plan, was: State | null, still: boolean) {
  const [one, to, bar] = [leaf, pageBox(plan), barBox(plan, still ? 0 : menu.width())];
  if (!one || !to || !bar || !ebony) return;
  one.place = plan.things.leaf;
  const open = isSeen(parts.ebony);
  // From one page to another by a word in it there is nothing to see but the other page.
  if (still || (was?.page != null && !open)) {
    drop(left);
    if (open) ebony.lay(bar, windowOf(plan));
    return one.shape.lay(to, to);
  }
  const folding = left;
  // The pill has another place on the page, and is seen where it was until now.
  const from = folding?.shape.seen() ?? (open ? ebony.seen() : null) ?? (was && barBox(was.plan, barSeen())) ?? bar;
  const dusk = folding && getComputedStyle(duskOf(folding) ?? folding.node).opacity;
  drop(folding);
  if (gone) {
    left = gone;
    left.keep();
  }
  see(true, parts.shadow);
  one.shape.from(from);
  one.shape.lay(to, to, WITH_PILL);
  if (dusk !== null) return fade(duskOf(one), 0, TO_PAPER_MS, dusk);
  if (!open) {
    ebony.from(from);
    see(true, parts.ebony, parts.words);
    fade(parts.words, 0, 0);
    fade(parts.ebony, 1, 0);
  }
  ebony.lay(to, windowOf(plan), WITH_PILL);
  fade(parts.words, 0, AWAY_MS);
  fade(parts.ebony, 0, TO_PAPER_MS);
}

/** The page folds back into the pill, from wherever it is seen. */
function closePage({ plan }: State, was: State, still: boolean) {
  // It ends as the bar that says what is on the board now, so that no second one is seen there.
  const bar = barBox(plan, still ? 0 : menu.width());
  const place = was.plan.things.leaf;
  const from = gone?.shape.seen() ?? pageBox(was.plan);
  drop(left);
  if (still || !gone || !bar || !place || !from) return see(false, parts.shadow);
  left = gone;
  left.keep();
  see(true, parts.shadow);
  const [board, picture] = [was.plan.things.board, left.node.querySelector<HTMLElement>(':scope > .last-board')];
  if (picture && board) Object.assign(picture.style, board.away ? { display: 'none' } : { left: `${board.x - place.x}px`, top: `${board.y - place.y}px` });
  left.shape.from(from);
  left.shape.lay(bar, place, WITH_PILL);
  const dusk = duskOf(left);
  if (dusk) fade(dusk, 1, TO_EBONY_MS, isFading(dusk) ? undefined : '0', STAYS_PAPER_MS);
  // It had not become the page yet, so the ebony over it turns round as well.
  if (!was.menu && isSeen(parts.ebony)) ebony?.lay(bar, windowOf(plan), WITH_PILL);
}

function follow(now: State) {
  const was = before;
  before = now;
  const { plan, page } = now;
  const still = isStill() || !was || !isSame(windowOf(was.plan), windowOf(plan));
  const place = plan.things.leaf;
  // What becomes a page is not folded first.
  const opens = page !== null && page !== was?.page;
  if (opens) openPage(plan, was, still);
  else if (page === null && was?.page) closePage(now, was, still);
  else if (leaf && place && !(leaf.place && isSame(leaf.place, place))) {
    leaf.place = place;
    if (leaf.shape.isGoing()) leaf.shape.lay(pageBox(plan)!, place);
    else leaf.shape.from(pageBox(plan)!);
  }
  if (now.menu || (was?.menu && !opens)) layMenu(now, was, still);
  gone = null;
}

/** Says what is open now. Everything that is seen of it follows. */
export function useFold(plan: Plan, page: LibraryView | null, now: MenuNow | null) {
  useLayoutEffect(() => follow({ plan, page, menu: now }));
}

// ---------- for a finger ----------

export const fold = {
  /** So much of the way from the bar to the menu is open. */
  hold(share: number, bar: Box, open: Box) {
    if (!ebony || !before) return;
    const h = bar.h + (open.h - bar.h) * share;
    ebony.lay({ ...open, y: open.y + open.h - h, h }, windowOf(before.plan));
  },
  /** How much of it is open now, for a finger that takes it in the middle. */
  share: (bar: Box, open: Box) => ((ebony?.seen()?.h ?? bar.h) - bar.h) / (open.h - bar.h),
};
