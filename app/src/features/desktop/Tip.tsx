import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

const WAIT_MS = 500;
/** This soon after the last one, the next comes at once. */
const STILL_READING_MS = 300;

/** A name that is cut has the whole of it in its tip. One that is not cut can be read already. */
function isRead(target: HTMLElement): boolean {
  const name = target.querySelector('.clip') ?? target;
  return name.textContent === target.dataset.tip && !target.dataset.key && name.scrollWidth <= name.clientWidth && name.scrollHeight <= name.clientHeight + 1;
}

/** What it says can change while it is read. */
function Says({ on }: { readonly on: HTMLElement }) {
  const subscribe = useCallback((listener: () => void) => {
    const watch = new MutationObserver(listener);
    watch.observe(on, { attributeFilter: ['data-tip'] });
    return () => watch.disconnect();
  }, [on]);
  return useSyncExternalStore(subscribe, () => on.dataset.tip);
}

/**
 * What a button does, and the key that does the same, a moment after the pointer or the focus rests on it. One for the whole
 * page. What only explains itself (`data-explains`) has a longer one, and tells it to a finger and a pen too, until the next touch.
 */
export function Tip() {
  const [on, setOn] = useState<HTMLElement | null>(null);
  const [place, setPlace] = useState<{ readonly left: number; readonly top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let showing = false;
    let left = -Infinity;
    /** What the last tip is about, or the one that is waited for. */
    let about: HTMLElement | null = null;
    /** A finger or a pen asked for it. It is gone from there before anybody has read it. */
    let touched = false;
    const hide = () => {
      clearTimeout(timer);
      if (showing) left = performance.now();
      showing = false;
      touched = false;
      setOn(null);
    };
    /** Something was done, so the next tip waits again. */
    const drop = () => {
      hide();
      left = -Infinity;
    };
    const show = (event: Event, after: number) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>('[data-tip]') ?? null;
      const from = (event as PointerEvent).relatedTarget;
      if (!target || (from instanceof Node && target.contains(from))) return;
      hide();
      about = target;
      timer = setTimeout(() => {
        if (!target.isConnected || !target.dataset.tip || isRead(target)) return;
        showing = true;
        setOn(target);
      }, performance.now() - left < STILL_READING_MS ? 0 : after);
    };
    /** Where the pointer last pressed: a button that comes up there was not looked for. */
    let pressed = '';
    const placeOf = ({ clientX, clientY }: PointerEvent) => `${clientX} ${clientY}`;
    const onOver = (event: PointerEvent) => {
      // While something is pulled the browser says again and again that the pointer has come to it, and nobody asks what it does.
      if (event.pointerType !== 'touch' && !event.buttons && placeOf(event) !== pressed) show(event, WAIT_MS);
    };
    const onDown = (event: PointerEvent) => {
      pressed = placeOf(event);
      // A pen can rest over a thing and show its tip like a mouse, and its press asks for it all the same.
      const target = event.pointerType === 'mouse' ? null : (event.target as Element | null)?.closest<HTMLElement>('[data-explains]');
      const again = touched && target === about;
      drop();
      if (!target?.dataset.tip || again) return;
      about = target;
      showing = touched = true;
      setOn(target);
    };
    const onOut = (event: PointerEvent) => {
      if (touched) return;
      const target = (event.target as Element | null)?.closest('[data-tip]');
      if (target && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) hide();
    };
    const onFocus = (event: FocusEvent) => {
      const target = event.target as Element;
      // Back from a menu or a window that closed: the button was just used, and its tip would lie over what is read next.
      const closed = (event.relatedTarget as Element | null)?.closest('[popover], dialog');
      if (closed && !closed.contains(target)) return;
      if (target.matches(':focus-visible')) show(event, 0);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('focusin', onFocus);
    // The press of a finger takes the focus from where it was.
    const onLeave = () => {
      if (!touched) drop();
    };
    document.addEventListener('focusout', onLeave, true);
    document.addEventListener('keydown', drop, true);
    // What moves away takes its tip along. A list beside it may follow by itself what the pointer came to.
    const onScroll = (event: Event) => {
      if (about && (event.target as Node).contains(about)) drop();
    };
    document.addEventListener('scroll', onScroll, true);
    return () => {
      hide();
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onLeave, true);
      document.removeEventListener('keydown', drop, true);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!on || !box.current) return;
    const anchor = on.getBoundingClientRect();
    const { width, height } = box.current.getBoundingClientRect();
    // Beside a long upright thing: over it, it would be far from what can be taken there.
    const side = on.dataset.tipSide;
    if (side) {
      setPlace({ left: side === 'right' ? anchor.right + 8 : anchor.left - width - 8, top: Math.max(8, anchor.top + anchor.height / 2 - height / 2) });
      return;
    }
    const above = anchor.top - height - 7;
    setPlace({
      left: Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + anchor.width / 2 - width / 2)),
      top: above > 6 ? above : anchor.bottom + 7,
    });
  }, [on]);

  if (!on) return null;
  const { key, explains } = on.dataset;
  return (
    // The button says the same to a screen reader by its name or description.
    <div ref={box} className={`tip${explains === undefined ? '' : ' long'}`} aria-hidden style={place ?? { left: 0, top: 0, visibility: 'hidden' }}>
      <Says on={on} />
      {key ? <kbd>{key}</kbd> : null}
    </div>
  );
}
