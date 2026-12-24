import type { Loss } from '../board/play/loss';
import type { Toast } from '../toast';
import type { PillWords } from './pillWords';
import { sayingOf } from './sayings';

const STATE: PillWords = { kind: 'words', text: 'Your move' };
const toast = (set: Partial<Toast> = {}): Toast => ({ id: 1, text: 'Deleted.', tone: 'plain', action: { label: 'Undo', run: () => undefined }, of: null, ...set });
const loss = (set: Partial<Loss> = {}): Loss => ({ piece: 'q', square: 'f7', got: null, before: '', now: '', ...set });
const NOTHING = { refused: null, toast: null, loss: null, words: STATE };

/** What is read, and the button beside it. */
const read = (of: Partial<typeof NOTHING | { refused: string | null; toast: Toast | null; loss: Loss | null; words: PillWords | null }>) => {
  const said = sayingOf({ ...NOTHING, ...of });
  return said && [said.what, said.words.kind === 'words' ? said.words.text : said.words.kind, said.button?.label ?? null];
};

test('one thing at a time: why a piece went back, then what was just done, then a lost piece, and else how the board stands', () => {
  const [refused, done, lost] = ['Your king would be in check there.', toast(), loss()];
  expect(read({ refused, toast: done, loss: lost })).toEqual(['refused', refused, null]);
  expect(read({ toast: done, loss: lost })).toEqual(['toast', 'Deleted.', 'Undo']);
  expect(read({ loss: lost })).toEqual(['lost', 'Your queen was taken', 'Take it back']);
  expect(read({})).toEqual(['state', 'Your move', null]);
  expect(read({ words: null })).toBeNull();
});

test('a lost piece says what was got for it', () => {
  expect(read({ loss: loss({ piece: 'r', got: 'n' }) })).toEqual(['lost', 'Your rook was taken for a knight', 'Take it back']);
});

test('only an Undo has a key, and a message without anything to do has no button', () => {
  const key = (one: Toast) => sayingOf({ ...NOTHING, toast: one })!.button?.hotkey;
  expect(key(toast())).toBe('Ctrl Z');
  expect(key(toast({ action: { label: 'Open', run: () => undefined } }))).toBeUndefined();
  expect(sayingOf({ ...NOTHING, toast: toast({ action: null }) })!.button).toBeNull();
});
