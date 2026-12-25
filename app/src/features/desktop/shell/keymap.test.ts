import { actOf, isComposing, type Key, type Where } from './keymap';
import { PLACE_KEYS } from './places';

const NOWHERE: Where = { over: false, typing: false, empty: false, onButton: false, onNothing: true, plays: false };
const press = (key: string, held: Partial<Key> = {}, where: Partial<Where> = {}) =>
  actOf({ key, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...held }, { ...NOWHERE, ...where });

test('the keys of the page', () => {
  expect(['ArrowLeft', 'ArrowRight', 'Home', 'End', 'a', 'f', 'F', 'v', 'Enter', 'Escape'].map((key) => press(key))).toEqual(['back', 'on', 'start', 'end', 'type', 'turn', 'turn', 'engine', 'press', 'leave']);
  expect(['1', 'Tab', 'Shift', 'ArrowUp'].map((key) => press(key))).toEqual([null, null, null, null]);
});

test('whoever begins to write while the cursor is nowhere writes in the text box, from the first letter on', () => {
  expect(['w', 'h', 'c', 'n', 'ü', 'W'].map((key) => press(key))).toEqual(['write', 'write', 'write', 'write', 'write', 'write']);
  // A sentence and a move of a piece begin large, also with a letter that the page has a use for when it is small.
  expect(['I', 'S', 'B'].map((key) => press(key, { shiftKey: true }))).toEqual(['write', 'write', 'write']);
  // With Caps Lock on, it is still the key of the page.
  expect(press('B')).toBe('boards');
  expect(press('?', { shiftKey: true })).toBe('keys');
  expect(press('w', {}, { over: true })).toBeNull();
  expect(press('w', {}, { typing: true, empty: true, onNothing: false })).toBeNull();
});

test('each place has a letter, and no two keys of the page are one', () => {
  expect(['p', 'g', 'u', 'l', 'e', 'r', 'i', 'y'].map((key) => press(key))).toEqual(['play', 'games', 'puzzles', 'lessons', 'encyclopedia', 'progress', 'ai', 'you']);
  expect(['P', 's', 'b'].map((key) => press(key))).toEqual(['play', 'home', 'boards']);
  // A letter that two of them had would lead to one of them only.
  const taken = ['a', 'f', 'v', 't', 'm', 's', 'b', ...Object.values(PLACE_KEYS).map((letter) => letter.toLowerCase())];
  expect(new Set(taken).size).toBe(taken.length);
  expect(['g', 's', 'b'].map((key) => press(key, {}, { typing: true, empty: true, onNothing: false }))).toEqual([null, null, null]);
  expect(press('g', { repeat: true })).toBeNull();
});

test('the menu opens with a slash too, also from an empty text box, and the keys are listed with a question mark', () => {
  expect(press('/')).toBe('search');
  expect(press('/', {}, { typing: true, empty: true, onNothing: false })).toBe('search');
  expect(press('?')).toBe('keys');
  // That can begin a question to the coach.
  expect(press('?', {}, { typing: true, empty: true, onNothing: false })).toBeNull();
});

test('search opens from everywhere, with Ctrl or Cmd', () => {
  expect(press('k', { ctrlKey: true }, { typing: true })).toBe('search');
  expect(press('K', { metaKey: true }, { over: true })).toBe('search');
  expect(press('ArrowLeft', { ctrlKey: true })).toBeNull();
});

test('the sheets on the table have keys of their own, and two of them are letters', () => {
  expect(['t', 'T', 'm', 'M'].map((key) => press(key))).toEqual(['talk', 'talk', 'score', 'score']);
  expect(['t', 'm'].map((key) => press(key, {}, { typing: true, empty: true, onNothing: false }))).toEqual([null, null]);
  // With Ctrl nothing is written, so these work from a text as well.
  expect(['b', 'j'].map((key) => press(key, { ctrlKey: true }, { typing: true, onNothing: false }))).toEqual(['list', 'alone']);
  expect(press('B', { metaKey: true })).toBe('list');
  expect(press('b', { ctrlKey: true }, { over: true })).toBeNull();
  expect(press('b', { ctrlKey: true, repeat: true })).toBeNull();
});

test('Ctrl Z takes back what the page has done, and in a text what was written', () => {
  expect(press('z', { ctrlKey: true })).toBe('undo');
  expect(press('z', { ctrlKey: true }, { typing: true, empty: true, onNothing: false })).toBe('undo');
  expect(press('z', { ctrlKey: true }, { typing: true, onNothing: false })).toBeNull();
  expect(press('z', { ctrlKey: true, altKey: true })).toBeNull();
});

test('with Ctrl and Shift together a letter is the browser\'s, and Caps Lock changes nothing', () => {
  // The bar of bookmarks, the tools of whoever builds pages, a page in private, and what was taken back once more.
  for (const key of ['B', 'J', 'K', 'Z']) expect(press(key, { ctrlKey: true, shiftKey: true })).toBeNull();
  expect(['K', 'B', 'J', 'Z'].map((key) => press(key, { ctrlKey: true }))).toEqual(['search', 'list', 'alone', 'undo']);
});

test('with Alt it goes from thread to thread, from an empty text box too', () => {
  const empty = { typing: true, empty: true, onNothing: false };
  expect(press('ArrowUp', { altKey: true }, empty)).toBe('threadBefore');
  expect(press('ArrowDown', { altKey: true })).toBe('threadAfter');
  // A Mac writes a letter of its own with Alt.
  expect(press('˜', { altKey: true, code: 'KeyN' })).toBe('new');
  expect(press('˜', { altKey: true, code: 'KeyN' }, empty)).toBe('new');
  expect(press('ArrowLeft', { altKey: true })).toBeNull();
  // Alt Gr is Ctrl and Alt.
  expect(press('n', { altKey: true, ctrlKey: true, code: 'KeyN' })).toBeNull();
});

test('in a field with something in it the keys with Alt are the field\'s: "ñ" on a Mac, and Alt Down that opens a list', () => {
  const field = { typing: true, empty: false, onNothing: false };
  // Option N on a Mac, before the letter that the tilde goes on.
  expect(press('Dead', { altKey: true, code: 'KeyN' }, field)).toBeNull();
  expect(['ArrowUp', 'ArrowDown'].map((key) => press(key, { altKey: true }, field))).toEqual([null, null]);
});

test('while typing, every letter is a letter', () => {
  expect(['f', '/', ' ', 'Enter', 'ArrowLeft', 'Home'].map((key) => press(key, {}, { typing: true, onNothing: false, plays: true }))).toEqual([null, null, null, null, null, null]);
  expect(press('Escape', {}, { typing: true, onNothing: false })).toBe('blur');
});

test('in an empty text box the keys along the moves still go along the moves', () => {
  const empty = { typing: true, empty: true, onNothing: false, plays: true };
  expect(['ArrowLeft', 'ArrowRight', 'Home', 'End', ' '].map((key) => press(key, {}, empty))).toEqual(['back', 'on', 'start', 'end', 'pause']);
  expect(['f', '1'].map((key) => press(key, {}, empty))).toEqual([null, null]);
  expect(press('ArrowLeft', {}, { ...empty, empty: false })).toBeNull();
});

test('Space pauses what plays, and presses the button that has the focus', () => {
  expect(press(' ')).toBeNull();
  expect(press(' ', {}, { plays: true })).toBe('pause');
  expect(press(' ', {}, { plays: true, onButton: true, onNothing: false })).toBeNull();
});

test('Enter goes on when the focus is on nothing, and from the text box while nothing is written there', () => {
  expect(press('Enter', {}, { onNothing: false })).toBeNull();
  expect(press('Enter', {}, { onNothing: false, typing: true, empty: true })).toBe('press');
  expect(press('Enter', {}, { onNothing: false, typing: true })).toBeNull();
  expect(press('Enter', { repeat: true })).toBeNull();
});

test('a key that ends a word of a Japanese or a Chinese keyboard is not the page\'s, in Safari too', () => {
  expect(isComposing({ isComposing: true, keyCode: 229 })).toBe(true);
  // Safari sends the Enter after the word is done.
  expect(isComposing({ isComposing: false, keyCode: 229 })).toBe(true);
  expect(isComposing({ isComposing: false, keyCode: 13 })).toBe(false);
});

test('a menu and a dialog close themselves, and a held key only steps', () => {
  expect(press('Escape', {}, { over: true })).toBeNull();
  expect(press('ArrowRight', {}, { over: true })).toBeNull();
  expect(press('ArrowRight', { repeat: true })).toBe('on');
  expect(press('f', { repeat: true })).toBeNull();
});
