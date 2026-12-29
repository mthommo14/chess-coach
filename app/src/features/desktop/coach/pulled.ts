// A phone's sheet in a hand. It follows the finger, and the board shrinks by the same measure: up there the board is small,
// with the scoresheet beside it. It is taken by its head (Pull.tsx), or by the words in it where there is nothing to scroll.
import { useRef, type PointerEvent, type RefCallback } from 'react';

import { between } from '../geometry';
import { table, thing } from '../shell/table/things';
import { usePulled, type Point, type Pull } from '../shell/table/usePulled';
import { goesAlong } from './raised';

/** A finger that presses is never quite still. */
const STILL = 6;
/** Past its two places the sheet follows the finger with this share of the way. */
const PAST = 0.25;
/** So far a browser lets a finger go before it takes that for a pull. */
const SLOP = 15;

const held = (share: number) => (share < 0 ? share * PAST : share > 1 ? 1 + (share - 1) * PAST : share);

/** The sheet goes with a finger that has gone `begun` already, and is where the finger lets it go. */
function take(up: boolean, onUp: (up: boolean) => void, begun = 0): Pull | null {
  const [low, high] = [table.draft(null, { up: false }).things, table.draft(null, { up: true }).things];
  if (!low.talk || !high.talk || !low.board || !high.board) return null;
  const way = low.talk.y - high.talk.y;
  if (way <= 0) return null;
  const [talk, board] = [{ low: low.talk, high: high.talk }, { low: low.board, high: high.board }];
  const score = low.score && high.score && !high.score.away ? { low: low.score, high: high.score } : null;
  // It can be caught on its way.
  const from = (talk.low.y - (table.mover('talk')?.seen()?.y ?? (up ? talk.high.y : talk.low.y)) + begun) / way;
  let far = 0;
  // The names at the board go meanwhile (stage.css). The styles are told here, because a rule that looks for the hand in all
  // of the page is asked again with every change in it.
  document.documentElement.dataset.pulls = 'sheet';
  return {
    to: ({ y }) => {
      far = up ? y : -y;
      const share = held(from - y / way);
      const top = talk.low.y - way * share;
      table.put({
        // As high as it will be up there, so that its words are laid out once and not with every step. It comes first, because
        // it is asked where its foot is, which costs nothing as long as nothing was written.
        talk: { ...talk.high, y: top, sunk: top - talk.high.y },
        board: between(board.low, board.high, share),
        ...(score ? { score: between(score.low, score.high, share) } : {}),
      });
      return true;
    },
    end: (done, _at, speed) => {
      delete document.documentElement.dataset.pulls;
      const goes = done && goesAlong(far, up ? speed.y : -speed.y);
      table.release(() => goes && onUp(!up));
    },
  };
}

export const usePulledHead = (up: boolean, onUp: (up: boolean) => void) => usePulled(() => take(up, onUp), { after: STILL });

// ---------- by its words ----------

/** It has not come to its place yet, and a finger that takes it there catches it. */
function isOnItsWay(): boolean {
  const seen = table.mover('talk')?.seen();
  const place = table.plan()?.things.talk;
  return !!seen && !!place && Math.abs(seen.y - place.y) > 1;
}

/** Whether something between the finger and the sheet has more to show in the direction that the finger comes from. */
function scrolls(target: Element, sheet: Element, down: boolean): boolean {
  for (let at: Element | null = target; at && at !== sheet; at = at.parentElement) {
    const most = at.scrollHeight - at.clientHeight;
    const more = down ? at.scrollTop : most - at.scrollTop;
    if (most > 1 && more > 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)) return true;
  }
  return false;
}

/** Whether a finger that has gone so far from `target` pulls the sheet. The page has all other ways: it is scrolled first. */
function pullsSheet(sheet: HTMLElement, target: Element, { x, y }: Point): boolean {
  // The head has a hand of its own, and in the text box a finger puts the cursor somewhere.
  if (sheet.dataset.hold !== 'phone' || Math.abs(y) <= Math.abs(x) || target.closest('.pull-head, textarea')) return false;
  if (isOnItsWay()) return true;
  const down = y > 0;
  return down === (sheet.dataset.up !== undefined) && !scrolls(target, sheet, down);
}

/**
 * The sheet as a thing of the table. While a finger pulls it the browser scrolls nothing, and it has to hear that from the
 * first move on: whatever it has begun to scroll itself is taken out of the hand.
 */
export const sheetInHand: RefCallback<HTMLElement> = (sheet) => {
  if (!sheet) return undefined;
  let from: Point = { x: 0, y: 0 };
  /** The browser has this finger, and keeps it. */
  let given = false;
  sheet.addEventListener('touchstart', ({ touches }) => {
    given = touches.length !== 1;
    from = { x: touches[0]!.clientX, y: touches[0]!.clientY };
  }, { passive: true });
  sheet.addEventListener('touchmove', (event) => {
    if (given || !event.cancelable) return;
    const by = { x: event.touches[0]!.clientX - from.x, y: event.touches[0]!.clientY - from.y };
    const has = sheet.dataset.held !== undefined;
    if (has || pullsSheet(sheet, event.target as Element, by)) {
      event.preventDefault();
      // The talk would take it for a reader who goes back up (following.ts).
      event.stopPropagation();
    } else given = Math.hypot(by.x, by.y) > STILL;
  }, { passive: false, capture: true });
  return thing('talk')(sheet);
};

/** For the sheet itself: a finger anywhere in it, but not on its head. A mouse marks words there. */
export function usePulledWords(up: boolean, onUp: (up: boolean) => void) {
  const sheet = useRef<HTMLElement | null>(null);
  const hands = usePulled(
    (by, target) => (sheet.current && pullsSheet(sheet.current, target, by) ? take(up, onUp, Math.max(-SLOP, Math.min(SLOP, by.y))) : null),
    { after: STILL },
  );
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse') return;
      sheet.current = event.currentTarget;
      hands.onPointerDown(event);
    },
  };
}
