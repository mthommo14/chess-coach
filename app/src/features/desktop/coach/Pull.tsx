// The handle of a phone's sheet: pulled up or pressed, the sheet covers the board, and pulled down or pressed it goes back.
import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

import { reducedMotion } from '../motion';
import { goesAlong } from './raised';

const MOVE_MS = 180;
const OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
/** A finger that presses is never quite still. */
const STILL = 6;

interface Held {
  readonly id: number;
  readonly from: number;
  at: number;
  time: number;
  speed: number;
}

/** `label` says what there is more of. */
export function Pull({ up, label, onUp }: { readonly up: boolean; readonly label: string; readonly onUp: (up: boolean) => void }) {
  const handle = useRef<HTMLButtonElement>(null);
  const held = useRef<Held | null>(null);
  /** The last press became a pull. */
  const pulled = useRef(false);
  /** How far from its place the sheet is drawn, in pixels, and what that place was. */
  const place = useRef({ up, off: 0 });
  const sheet = () => handle.current!.parentElement!;
  /** The way between its two places is the height of the board and the rows around it. */
  const way = () => (sheet().previousElementSibling as HTMLElement).offsetHeight;
  const draw = (off: number) => {
    place.current.off = off;
    sheet().style.setProperty('--off', `${off}px`);
  };
  /** Slides from where it is drawn into its place. */
  const settle = () => {
    const { off } = place.current;
    draw(0);
    if (off !== 0 && !reducedMotion()) sheet().animate([{ marginTop: `${off + 4}px` }, { marginTop: '4px' }], { duration: MOVE_MS, easing: OUT });
  };
  useLayoutEffect(() => {
    if (place.current.up === up) return;
    place.current = { up, off: place.current.off + (up ? way() : -way()) };
    settle();
  });
  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    held.current = { id: event.pointerId, from: event.clientY, at: event.clientY, time: event.timeStamp, speed: 0 };
    pulled.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const now = held.current;
    if (!now || now.id !== event.pointerId) return;
    const off = event.clientY - now.from;
    if (!pulled.current && Math.abs(off) < STILL) return;
    pulled.current = true;
    now.speed = (event.clientY - now.at) / Math.max(1, event.timeStamp - now.time);
    now.at = event.clientY;
    now.time = event.timeStamp;
    draw(up ? Math.min(way(), Math.max(0, off)) : Math.max(-way(), Math.min(0, off)));
  };
  const onPointerEnd = (event: PointerEvent<HTMLButtonElement>) => {
    const now = held.current;
    if (now?.id !== event.pointerId) return;
    held.current = null;
    if (!pulled.current) return;
    const down = up ? 1 : -1;
    if (event.type === 'pointerup' && goesAlong(place.current.off * down, now.speed * down)) onUp(!up);
    else settle();
  };
  const onClick = (event: MouseEvent) => {
    // The end of a pull is a click as well. One from the keyboard has no count.
    if (event.detail > 0 && pulled.current) return;
    onUp(!up);
  };
  return (
    <button ref={handle} type="button" className="pull" aria-label={label} aria-expanded={up} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onClick={onClick} />
  );
}
