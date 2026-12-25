// What a key means for the whole page. Pure; shell/pageKeys.ts listens and does it.
// A part that uses the arrow keys itself, such as the board or a list, keeps them.
import { PLACE_KEYS, type Goes } from './places';

export type KeyAct =
  /** The menu with the cursor in its field, and the sheet of all keys. */
  | 'search'
  | 'keys'
  | 'new'
  | 'threadBefore'
  | 'threadAfter'
  | 'back'
  | 'on'
  | 'start'
  | 'end'
  | 'pause'
  | 'press'
  /** To the text box, and there with the letter that was pressed. */
  | 'type'
  | 'write'
  | 'turn'
  /** The engine, on and off. */
  | 'engine'
  | 'leave'
  | 'undo'
  | 'blur'
  /** Where a new thread begins, and all the boards. */
  | 'home'
  | 'boards'
  /** The sheets on the table: the list, the talk, the scoresheet, and the board alone. */
  | 'list'
  | 'talk'
  | 'score'
  | 'alone'
  /** The places of the menu. */
  | Goes;

export interface Key {
  readonly key: string;
  /** The place of the key, for Alt N: with Alt a Mac writes another letter. */
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat: boolean;
}

export interface Where {
  /** A menu or a dialog is open, and closes itself. */
  readonly over: boolean;
  readonly typing: boolean;
  /** Nothing is written there yet, so the keys that move in a text have nothing to do in it. */
  readonly empty: boolean;
  /** The focus is on something that Enter and Space press or use. */
  readonly onButton: boolean;
  /** The focus is on nothing, or on a square or a move that had no use for the key. */
  readonly onNothing: boolean;
  /** Something plays, or was playing and can go on. */
  readonly plays: boolean;
}

/**
 * The key belongs to a word that is being put together, as with a Japanese or a Chinese keyboard, and not to the page.
 * Safari sends the Enter that ends such a word after the word is done, and then only the old key code says so.
 */
export const isComposing = (event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>): boolean => event.isComposing || event.keyCode === 229;

const PLAIN: Readonly<Record<string, KeyAct>> = {
  ArrowLeft: 'back',
  ArrowRight: 'on',
  Home: 'start',
  End: 'end',
  '/': 'search',
  '?': 'keys',
  a: 'type',
  f: 'turn',
  v: 'engine',
  t: 'talk',
  m: 'score',
  s: 'home',
  b: 'boards',
  ...Object.fromEntries(Object.entries(PLACE_KEYS).map(([goes, letter]) => [letter.toLowerCase(), goes as Goes])),
};
/** With Ctrl or Cmd, and from a text too: none of them writes anything there. */
const WITH_CTRL: Readonly<Record<string, KeyAct>> = { b: 'list', j: 'alone' };
/** These go on while the key is held down. */
const HELD: readonly KeyAct[] = ['back', 'on', 'threadBefore', 'threadAfter'];

export function actOf(key: Key, where: Where): KeyAct | null {
  const act = meaning(key, where);
  return act && key.repeat && !HELD.includes(act) ? null : act;
}

/** The keys that move in a text, and in an empty field of the page along the moves. */
const STEPS = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
const LETTER = /^\p{L}$/u;

function meaning({ key, code, ctrlKey, metaKey, altKey, shiftKey }: Key, { over, typing, empty, onButton, onNothing, plays }: Where): KeyAct | null {
  // The Alt Gr key is Ctrl and Alt together, and writes a letter.
  if ((ctrlKey || metaKey) && altKey) return null;
  if (ctrlKey || metaKey) {
    // With Shift as well they are the browser's: its bookmarks, its tools.
    if (shiftKey) return null;
    const letter = key.toLowerCase();
    if (letter === 'k') return 'search';
    if (over) return null;
    return letter === 'z' ? (!typing || empty ? 'undo' : null) : (WITH_CTRL[letter] ?? null);
  }
  if (over) return null;
  if (altKey) {
    // In a field they are its own: a Mac writes "ñ" and goes along a text with them, and Alt Down opens a list.
    if (typing && !empty) return null;
    return key === 'ArrowUp' ? 'threadBefore' : key === 'ArrowDown' ? 'threadAfter' : code === 'KeyN' ? 'new' : null;
  }
  if (key === 'Escape') return typing ? 'blur' : 'leave';
  // No question to the coach begins with this one, and on a table the focus is in the empty text box most of the time.
  if (key === '/' && empty) return 'search';
  if (typing && !(empty && (STEPS.includes(key) || key === ' ' || key === 'Enter'))) return null;
  if (key === 'Enter') return onNothing || empty ? 'press' : null;
  if (key === ' ') return plays && !onButton ? 'pause' : null;
  // Somebody begins to write and thinks that the cursor is in the text box. The page's own letters are all pressed small, or
  // "What about f5?" would lose its first three to them and arrive as "t about f5?".
  if (LETTER.test(key) && (shiftKey || !(key.toLowerCase() in PLAIN))) return 'write';
  return PLAIN[key.length === 1 ? key.toLowerCase() : key] ?? null;
}
