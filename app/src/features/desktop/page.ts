// What every page of the web app stands on: the colours, the sizes and the shared parts, and the theme and the thread
// on the page itself, so that everything in it takes them from there.
import './styles/tokens.css';
import './styles/base.css';
import './styles/parts.css';
import './styles/contrast.css';

import { useLayoutEffect } from 'react';

import { useScheme } from './scheme';
import type { Tint } from './threads';

/** Gives the page its theme and the colour of a thread. An element inside can have another with `data-thread`. */
export function usePage(thread: Tint) {
  const scheme = useScheme();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.still = '';
    root.dataset.theme = scheme;
    root.dataset.thread = thread;
    // Reading a colour makes the browser work them all out now, while nothing may fade.
    const room = getComputedStyle(root).getPropertyValue('--room').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', room);
    void document.body.offsetHeight;
    delete root.dataset.still;
  }, [scheme, thread]);
}
