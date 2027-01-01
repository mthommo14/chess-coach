// Every key of the page in words, for the sheet that `?` opens. `allKeys.test.ts` holds that none of keymap.ts is missing, and
// that each says what the key does. Pure.
import type { KeyAct } from './keymap';
import { MENU_PLACES, PLACE_KEYS } from './places';

interface KeyRow {
  /** Any of them, each as it is written on the keyboard. "Alt N" is two that are pressed together. */
  readonly keys: readonly string[];
  readonly does: string;
  /** What keymap.ts calls it. None for a key that a part of the page hears itself. */
  readonly acts: readonly KeyAct[];
}
interface KeyGroup {
  readonly title: string;
  readonly rows: readonly KeyRow[];
}

const row = (keys: string | readonly string[], does: string, ...acts: readonly KeyAct[]): KeyRow => ({ keys: typeof keys === 'string' ? [keys] : keys, does, acts });

/** In two columns where there is room, the first two in the first of them. */
export const ALL_KEYS: readonly KeyGroup[] = [
  {
    title: 'Go to',
    rows: [
      row(['/', 'Ctrl K'], 'Menu and search', 'search'),
      ...MENU_PLACES.map(({ goes, label }) => row(PLACE_KEYS[goes], label, goes)),
      row(PLACE_KEYS.you, 'You', 'you'),
      row('S', 'Start', 'home'),
      row('B', 'All boards', 'boards'),
      row('Shift Enter', 'From a row, what to do with it'),
    ],
  },
  {
    title: 'The coach',
    rows: [
      // Whoever just begins to write gets there too, and nobody has to know that.
      row('A', 'Ask', 'type', 'write'),
      row(['1 to 5', 'Alt 1 to 5'], 'Choose an answer'),
      row('Alt N', 'New thread', 'new'),
      row(['Alt ↑', 'Alt ↓'], 'Thread before, after', 'threadBefore', 'threadAfter'),
    ],
  },
  {
    title: 'The board',
    rows: [
      row(['←', '→'], 'One move back, on', 'back', 'on'),
      row(['Home', 'End'], 'To the start, to the end', 'start', 'end'),
      row('Space', 'Pause, and go on', 'pause'),
      row('Enter', 'The light button below', 'press'),
      row('F', 'Turn the board', 'turn'),
      row('V', 'The engine on, off', 'engine'),
      row('Ctrl Z', 'Undo what was just done, or drawn', 'undo'),
      row('Esc', 'One step out', 'leave', 'blur'),
    ],
  },
  {
    title: 'With the board in focus',
    rows: [
      row(['←', '→', '↑', '↓'], 'From square to square'),
      row('Enter', 'Pick a piece up, put it down'),
      row('P', 'Hear where the pieces are'),
    ],
  },
  {
    title: 'On the table',
    rows: [
      row('T', 'The coach\'s sheet', 'talk'),
      row('M', 'The scoresheet', 'score'),
      row('Ctrl B', 'The list of threads', 'list'),
      row('Ctrl J', 'The board alone', 'alone'),
      row('?', 'These keys', 'keys'),
    ],
  },
];
