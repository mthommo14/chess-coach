// A piece in the hand while a position is set up: from the board, or from a tray on the leaf beside it. It is heard on the
// window, because it goes from one to the other. Where it is belongs to no state: the piece is under the pointer in the
// very frame, without React.
import { pointToSquare } from '@/features/board/geometry';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { moved, pressed, putOn, ready, setSetting } from './setting';

/** How far a press may wander and still be a press. */
const SLACK = 5;

/** The board, as SetBoard.tsx has drawn it last. */
let board: { readonly at: HTMLElement; readonly orientation: 'white' | 'black' } | null = null;
export const drawnOn = (next: typeof board) => void (board = next);

/** Where the pointer is, for the piece that has just been lifted. */
let place = { x: 0, y: 0 };
let ghost: HTMLElement | null = null;
const follow = () => {
  if (ghost) ghost.style.transform = `translate(${place.x - ghost.offsetWidth / 2}px, ${place.y - ghost.offsetHeight / 2}px)`;
};
export function ghostIs(element: HTMLElement | null) {
  ghost = element;
  follow();
}

export function squareAt(x: number, y: number): string | null {
  if (!board) return null;
  const { left, top, width } = board.at.getBoundingClientRect();
  return pointToSquare(x - left, y - top, width, board.orientation);
}

let stop: (() => void) | null = null;
/** Puts back what is in the hand. */
export const letGo = () => stop?.();

/** `from` is the square it stands on, or null for one from a tray. A press that goes nowhere is a press. */
export function take(event: { readonly pointerId: number; readonly pointerType: string; readonly clientX: number; readonly clientY: number }, code: PieceCode, from: string | null) {
  letGo();
  const { pointerId, pointerType, clientX, clientY } = event;
  place = { x: clientX, y: clientY };
  let dragging = false;
  const isMine = (one: PointerEvent) => one.pointerId === pointerId;
  const onMove = (one: PointerEvent) => {
    if (!isMine(one)) return;
    place = { x: one.clientX, y: one.clientY };
    if (!dragging) {
      if (Math.hypot(place.x - clientX, place.y - clientY) < SLACK) return;
      dragging = true;
      setSetting((now) => ({ ...now, picked: null, drag: { code, from, finger: pointerType === 'touch' } }));
    }
    follow();
    const over = squareAt(place.x, place.y);
    setSetting((now) => (now.over === over ? now : { ...now, over }));
  };
  const onUp = (one: PointerEvent) => {
    if (!isMine(one)) return;
    const wasDragged = dragging;
    stop!();
    const square = squareAt(one.clientX, one.clientY);
    setSetting((now) => {
      if (!wasDragged) return from ? pressed(now, from) : ready(now, code);
      if (from) return moved(now, from, square);
      return square ? putOn(now, square, code) : now;
    });
  };
  const onCancel = (one: PointerEvent) => isMine(one) && stop?.();
  stop = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    stop = null;
    setSetting((now) => (now.drag || now.over ? { ...now, drag: null, over: null } : now));
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
}
