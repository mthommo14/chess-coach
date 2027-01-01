// The chapters of a lesson that the server is still working out while the player is in the first one. Which there are is
// only known once that is done, so it is asked about them, and nobody has to press anything before they are there.
import { useEffect } from 'react';

import { api } from '@/api/client';

import type { Board } from '../store/model';
import { chaptersCame, chaptersToCome } from '../store/walk';
import { workspace } from '../store/workspace';

/** After so long it is asked for the first time, and each time after twice as long as before. */
const FIRST_MS = 2000;
/** That is two minutes in all. Later steps bring the chapters along by themselves. */
const TIMES = 6;

export function useChapters(board: Board) {
  const { id } = board;
  const lesson = chaptersToCome(board);
  useEffect(() => {
    if (lesson === null) return undefined;
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const askAfter = (times: number) => {
      timer = setTimeout(async () => {
        const walk = document.visibilityState === 'hidden' ? null : await api.walk(lesson).catch(() => null);
        if (over) return;
        if (walk) workspace.change((now) => chaptersCame(now, walk), id);
        if (times + 1 < TIMES) askAfter(times + 1);
      }, FIRST_MS * 2 ** times);
    };
    askAfter(0);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [lesson, id]);
}
