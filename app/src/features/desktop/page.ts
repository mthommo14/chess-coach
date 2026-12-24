// What every page of the web app stands on: the theme, the table and the thread on the page itself, so that everything in
// it takes its colours from there.
import { useInsertionEffect, useLayoutEffect } from 'react';

import { useAppearance } from './appearance';
import { useScheme } from './scheme';
import type { Tint } from './threads';

/** Gives the page its theme, its table and the wood of a thread. An element inside can have another with `data-thread`. */
export function usePage(thread: Tint) {
  const scheme = useScheme();
  const { table } = useAppearance();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.still = '';
    root.dataset.theme = scheme;
    root.dataset.table = table;
    // Reading a colour makes the browser work them all out now, while nothing may fade.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--table').trim());
    void document.body.offsetHeight;
    delete root.dataset.still;
  }, [scheme, table]);
  // Only the squares and the edges of boards have its colours, and those never fade, so nothing has to be held still. It is
  // there before anything on the page is measured: everything takes its colours from here, and would be styled twice.
  useInsertionEffect(() => {
    document.documentElement.dataset.thread = thread;
  }, [thread]);
}
