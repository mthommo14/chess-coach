import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const WAIT_MS = 500;

/** What a button does, and the key that does the same, a moment after the pointer or the focus rests on it. One for the whole page. */
export function Tip() {
  const [on, setOn] = useState<HTMLElement | null>(null);
  const [place, setPlace] = useState<{ readonly left: number; readonly top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      setOn(null);
    };
    const show = (event: Event, after: number) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>('[data-tip]') ?? null;
      const from = (event as PointerEvent).relatedTarget;
      if (!target || (from instanceof Node && target.contains(from))) return;
      hide();
      timer = setTimeout(() => {
        if (target.isConnected) setOn(target);
      }, after);
    };
    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') show(event, WAIT_MS);
    };
    const onOut = (event: PointerEvent) => {
      const target = (event.target as Element | null)?.closest('[data-tip]');
      if (target && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) hide();
    };
    const onFocus = (event: FocusEvent) => {
      if ((event.target as Element).matches(':focus-visible')) show(event, 0);
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('focusin', onFocus);
    for (const name of ['focusout', 'pointerdown', 'keydown', 'scroll'] as const) document.addEventListener(name, hide, true);
    return () => {
      hide();
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('focusin', onFocus);
      for (const name of ['focusout', 'pointerdown', 'keydown', 'scroll'] as const) document.removeEventListener(name, hide, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!on || !box.current) return;
    const anchor = on.getBoundingClientRect();
    const { width, height } = box.current.getBoundingClientRect();
    const above = anchor.top - height - 7;
    setPlace({
      left: Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + anchor.width / 2 - width / 2)),
      top: above > 6 ? above : anchor.bottom + 7,
    });
  }, [on]);

  if (!on) return null;
  const { tip, key } = on.dataset;
  return (
    // The button says the same to a screen reader by its name or description.
    <div ref={box} className="tip" aria-hidden style={place ?? { left: 0, top: 0, visibility: 'hidden' }}>
      {tip}
      {key ? <kbd>{key}</kbd> : null}
    </div>
  );
}
