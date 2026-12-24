// The words of an answer come in many small pieces, often several within a frame, and each one drew the whole talk again.
// Here they are put together, and drawn once a frame at most.
import type { ChatAction } from '@/features/chat/chatReducer';

/** Waits for the next frame. Where there is none to wait for, as in a page that is not on show, it does not wait. */
function onFrame(run: () => void): () => void {
  if (typeof document === 'undefined' || document.hidden) {
    run();
    return () => undefined;
  }
  const frame = requestAnimationFrame(run);
  return () => cancelAnimationFrame(frame);
}

/** Passes everything on in the order it came. Whatever is not words is passed on at once, after the words before it. */
export function perFrame(dispatch: (action: ChatAction) => void, wait: (run: () => void) => () => void = onFrame): (action: ChatAction) => void {
  let words = '';
  let first: string | null = null;
  let cancel: (() => void) | null = null;

  function flush() {
    cancel?.();
    cancel = null;
    if (first === null) return;
    const [text, partId] = [words, first];
    [words, first] = ['', null];
    dispatch({ type: 'event', event: { event: 'text_delta', data: { text } }, partId });
  }

  return (action) => {
    if (action.type !== 'event' || action.event.event !== 'text_delta') {
      flush();
      dispatch(action);
      return;
    }
    words += action.event.data.text;
    const waits = first !== null;
    first ??= action.partId;
    // A page that was put away while a frame was waited for gets none.
    if (!waits || (typeof document !== 'undefined' && document.hidden)) {
      cancel?.();
      cancel = null;
      const stop = wait(flush);
      if (first !== null) cancel = stop;
    }
  };
}
