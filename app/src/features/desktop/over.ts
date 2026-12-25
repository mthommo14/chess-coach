// What lies over the page and is closed before anything else goes on: a menu, a window, the list of a phone. Each says
// here that it is there, so that the browser's Back can close the one on top (shell/history.ts).
import { useEffect, useEffectEvent, useRef } from 'react';

interface Layer {
  readonly close: () => void;
}

let layers: readonly Layer[] = [];
let listener: () => void = () => undefined;

export const over = {
  count: () => layers.length,
  /** Closes from the top until so many are left. */
  closeTo(count: number) {
    while (layers.length > count) {
      const top = layers.at(-1)!;
      // It counts as closed at once, also when it takes a moment to go.
      layers = layers.slice(0, -1);
      top.close();
    }
  },
  /** Called after each change that was not made with `closeTo`. */
  onChange(heard: () => void) {
    listener = heard;
  },
};

/** Something lies over the page now. Gives back what to call when it is closed, however that came about. */
export function layOver(close: () => void): () => void {
  const layer: Layer = { close };
  layers = [...layers, layer];
  listener();
  return () => {
    if (!layers.includes(layer)) return;
    layers = layers.filter((one) => one !== layer);
    listener();
  };
}

/** The same for as many as there are now, all closed in one way: the steps of a question, each back to the one before. */
export function useOver(count: number, close: () => void) {
  const lifts = useRef<(() => void)[]>([]);
  const onClose = useEffectEvent(close);
  useEffect(() => {
    while (lifts.current.length < count) lifts.current.push(layOver(() => onClose()));
    while (lifts.current.length > count) lifts.current.pop()!();
  }, [count]);
  useEffect(() => {
    const all = lifts.current;
    return () => {
      while (all.length > 0) all.pop()!();
    };
  }, []);
}
