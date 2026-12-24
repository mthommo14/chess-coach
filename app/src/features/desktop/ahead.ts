// What somebody is about to open is read before they do. Whatever leads somewhere has the name of what it opens in
// `data-ahead`, and one place listens for the whole page, so that no row needs a handler of its own.

/** How long the pointer or the focus rests on something before it counts. Passing over a list asks for nothing. */
export const AHEAD_MS = 60;

const nameAt = (target: EventTarget | null): string | null => (target as Element | null)?.closest?.<HTMLElement>('[data-ahead]')?.dataset.ahead ?? null;

/** Calls `read` with the name of what is pointed at, has the focus, or is being pressed. Returns how to stop. */
export function followAhead(read: (name: string) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let at: string | null = null;
  const rest = (name: string | null) => {
    if (name === at) return;
    at = name;
    clearTimeout(timer);
    if (name !== null) timer = setTimeout(() => read(name), AHEAD_MS);
  };
  // A finger that scrolls a list points at nothing. It is heard when it goes down.
  const onOver = ({ pointerType, target }: PointerEvent) => {
    if (pointerType !== 'touch') rest(nameAt(target));
  };
  const onFocus = ({ target }: FocusEvent) => rest(nameAt(target));
  const onDown = ({ target }: PointerEvent) => {
    const name = nameAt(target);
    if (name === null) return;
    clearTimeout(timer);
    at = name;
    read(name);
  };
  document.addEventListener('pointerover', onOver);
  document.addEventListener('focusin', onFocus);
  document.addEventListener('pointerdown', onDown);
  return () => {
    clearTimeout(timer);
    document.removeEventListener('pointerover', onOver);
    document.removeEventListener('focusin', onFocus);
    document.removeEventListener('pointerdown', onDown);
  };
}
