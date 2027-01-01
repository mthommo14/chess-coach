import { api } from '@/api/client';

import type { Control } from '../board/controlTable';
import { showFailure } from '../drive/walks';
import { hideToast, toastNow } from '../toast';
import { givesFor, labelOf, lengthOf, partsOf, type Bar } from './pillFit';
import { sayingOf } from './sayings';

/** A letter is 8 wide, so that the sums can be checked by hand. */
const eight = (text: string) => text.length * 8;
const hint: Control = { act: 'hint', look: 'quiet', label: 'Hint', icon: 'lightbulb' };
const back: Control = { act: 'takeBack', look: 'bare', label: 'Take back', icon: 'undo-2' };
const resign: Control = { act: 'resign', look: 'bare', label: 'Resign', icon: 'flag' };
const next: Control = { act: 'next', look: 'ink', label: 'Next puzzle', hotkey: 'Enter' };
const step = (far = false): Control => ({ act: 'back', look: 'step', label: 'Back one move', icon: 'chevron-left', far });
const pause: Control = { act: 'pause', look: 'main', label: 'Pause', icon: 'pause' };

const BAR: Bar = { left: [], right: [], next: null, saying: null, finds: null, pencil: null, rubs: false, turn: true, home: null, ask: false, keys: true };
const says = (text: string, what: 'state' | 'toast' = 'state', label?: string): Bar['saying'] => ({ what, words: { kind: 'words', text }, button: label ? { label } : null });
const gives = (bar: Partial<Bar>, room: number) => [...givesFor({ ...BAR, ...bar }, room, eight)];

test('where there is room for everything nothing is left out', () => {
  expect(gives({ left: [hint, back], right: [resign], saying: says('Your move') }, 640)).toEqual([]);
});

test('on a phone the buttons with a sign lose their words, and what goes on next keeps its own', () => {
  const game = { left: [hint, back], right: [resign], ask: true };
  expect(gives(game, 370)).toEqual(['words']);
  const solved = { left: [], right: [{ ...hint, act: 'again', label: 'Try it again' } as Control], next, ask: true };
  expect(gives(solved, 300)).toContain('words');
  expect(lengthOf(partsOf({ ...BAR, ...solved }, 300, eight), new Set(gives(solved, 300) as never))).toBeLessThanOrEqual(300);
});

test('what was just done has the room first, and the round button stays, because Space presses it', () => {
  const plays = { left: [step(true), step(), pause, step(), step(true)] };
  const said = gives({ ...plays, saying: says('The coach no longer speaks up by itself.', 'toast', 'Undo') }, 560);
  expect(said).toEqual(['middle']);
  const parts = partsOf({ ...BAR, ...plays }, 500, eight);
  expect(lengthOf(parts, new Set(['middle']))).toBeGreaterThan(lengthOf(partsOf(BAR, 500, eight), new Set()));
  // How the board stands never pushes away the buttons that belong to it.
  expect(gives({ ...plays, saying: says('A name that is much too long to be read here at all') }, 300)).not.toContain('middle');
});

test.each([undefined, 'Not deleted.', 'Not brought back.', 'Its conversation was not brought back.'])('what to do when ChessBrain does not answer can be read to its end on the smallest phone, after "%s"', async (before) => {
  globalThis.fetch = (async () => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch;
  showFailure(await api.path().catch((error: unknown) => error), before);
  const saying = sayingOf({ refused: null, toast: toastNow(), loss: null, words: null, near: false });
  hideToast();
  const bar = { ...BAR, left: [hint, back], ask: true, keys: false, saying };
  expect(lengthOf(partsOf(bar, 300, eight), givesFor(bar, 300, eight))).toBeLessThanOrEqual(300);
  const both = new RegExp(`^${before ?? 'ChessBrain does not answer.'} .*try again\\.$`, 'i');
  expect(saying!.words).toMatchObject({ text: expect.stringMatching(both), short: expect.stringMatching(both) });
});

test('a message about the game that was left leaves the next puzzle its buttons, on a phone as well', () => {
  const show: Control = { act: 'show', look: 'quiet', label: 'Show me', icon: 'eye' };
  const skip: Control = { act: 'skip', look: 'bare', label: 'Skip' };
  const saying: Bar['saying'] = { what: 'toast', words: { kind: 'words', text: 'You left your game.', short: 'Left your game' }, button: { label: 'Undo', hotkey: 'Ctrl Z' } };
  const table = { left: [step(), hint, show], right: [skip], saying, pencil: 'off' as const };
  const phone = { ...table, ask: true, keys: false };
  for (const [bar, room] of [[table, 640], [table, 560], [phone, 410], [phone, 380]] as const) {
    const given = givesFor({ ...BAR, ...bar }, room, eight);
    expect(given.has('middle')).toBe(false);
    expect(lengthOf(partsOf({ ...BAR, ...bar }, room, eight), given)).toBeLessThanOrEqual(room);
  }
  // Beside a table they keep their words too.
  expect(gives(table, 640)).not.toContain('words');
});

test('beside the small board of a page the steps go when they alone are too many, and the round button and the way back stay', () => {
  const page = { left: [step(true), step(), pause, step(), step(true)], home: 'Back to the board', keys: false };
  const long = (room: number) => lengthOf(partsOf({ ...BAR, ...page }, room, eight), givesFor({ ...BAR, ...page }, room, eight));
  expect(gives(page, 240)).not.toContain('middle');
  expect(gives(page, 200)).toContain('middle');
  for (const room of [200, 240]) expect(long(room)).toBeLessThanOrEqual(room);
});

test('under one of two boards a sentence becomes shorter before it is broken into two lines', () => {
  const leave: Control = { act: 'leave', look: 'ink', label: 'Back to the game' };
  const shows = { left: [step(true), step(), pause, step(), step(true)], next: leave, saying: { what: 'state', words: { kind: 'words', text: 'The coach is showing you', short: 'Showing you' }, button: null } } satisfies Partial<Bar>;
  expect(labelOf(leave, BAR, givesFor({ ...BAR, ...shows }, 640, eight))).toBe('Back to the game');
  // The way back is said in one word first.
  const less = givesFor({ ...BAR, ...shows }, 452, eight);
  expect(labelOf(leave, BAR, less)).toBe('Back');
  for (const room of [400, 420, 440, 452]) {
    const given = givesFor({ ...BAR, ...shows }, room, eight);
    expect(given.has('lines')).toBe(false);
    expect(lengthOf(partsOf({ ...BAR, ...shows }, room, eight), given)).toBeLessThanOrEqual(room);
  }
  // Beside "Board", which leads from a page to the table, it says where it goes.
  expect(labelOf(leave, { ...BAR, home: 'Back to the board' }, new Set(['home']))).toBe('Back to the game');
});

test('the bar has one length for all that is said from move to move, and for a move and the start of a game', () => {
  const long = (saying: Bar['saying']) => lengthOf(partsOf({ ...BAR, left: [hint, back], right: [resign], saying }, 640, eight), new Set());
  const among = ['Your move', 'Stockfish is thinking'];
  const [mine, theirs] = among.map((text) => long({ what: 'state', words: { kind: 'words', text, among }, button: null }));
  expect(mine).toBe(theirs);
  expect(mine).toBe(long(says('Stockfish is thinking')));
  const start = long({ what: 'state', words: { kind: 'start' }, button: null });
  expect(start).toBe(long({ what: 'state', words: { kind: 'move', number: '1.', san: 'e4', grade: null, bad: false }, button: null }));
});

test('of two things to choose between both can be read, on the smallest phone too', () => {
  const better: Control = { act: 'better', look: 'quiet', label: 'Find the better one', short: 'Find it', icon: 'undo-2' };
  const keep: Control = { act: 'keep', look: 'ink', label: 'Keep playing', hotkey: 'Enter' };
  const chooses = { left: [step(true), better], next: keep };
  const tablet = { ...chooses, saying: says('Good move'), pencil: 'off' as const };
  expect(gives(tablet, 680)).toEqual([]);
  for (const [bar, rooms] of [[tablet, [440, 500, 560, 640]], [{ ...chooses, ask: true, keys: false }, [300, 340, 370, 410]]] as const) {
    for (const room of rooms) {
      const given = givesFor({ ...BAR, ...bar }, room, eight);
      expect(given.has('words')).toBe(false);
      expect(lengthOf(partsOf({ ...BAR, ...bar }, room, eight), given)).toBeLessThanOrEqual(room);
    }
  }
  expect(labelOf(better, BAR, givesFor({ ...BAR, ...chooses, ask: true, keys: false }, 340, eight))).toBe('Find it');
});

test('something that was left out is there again when there is room for it after all', () => {
  // Without their words the buttons leave room for turning the board, which was given up before them.
  const game = { left: [hint, back], right: [resign], saying: says('Your move') };
  expect(gives(game, 330)).toEqual(['words']);
});

test('beside the small board of a low window the field and the way back say less, and neither is cut', () => {
  const page = { finds: 'Go anywhere, or find something', home: 'Back to the board' };
  expect(gives(page, 440).sort()).toEqual(['home', 'turn']);
  expect(gives(page, 300).sort()).toEqual(['finds', 'home']);
});

test.each([300, 370, 440, 516, 560, 640])('at %i nothing is longer than its place, whatever is said', (room) => {
  const bars: readonly Partial<Bar>[] = [
    { left: [step(true), step(), pause, step(), step(true)], saying: { what: 'state', words: { kind: 'move', number: '12.', san: 'Be2', grade: null, bad: false }, button: null }, home: 'Back to the board' },
    { left: [hint, back], right: [resign], ask: true, saying: says('Your queen was taken', 'toast', 'Take it back') },
    { left: [hint], next, ask: true, pencil: 'off' },
    { left: [hint], next, home: 'Back to the board', pencil: 'off' },
    { finds: 'Go anywhere, or find something', home: 'Back to the board' },
  ];
  for (const bar of bars) {
    const all = { ...BAR, ...bar };
    const least = lengthOf(partsOf(all, room, eight), givesFor(all, room, eight));
    expect(least).toBeLessThanOrEqual(room);
  }
});

test('the eraser comes, and the pencil stays beside it before the steps to both ends do', () => {
  const plays = { left: [step(true), step(), pause, step(), step(true)], pencil: 'off' as const };
  const room = lengthOf(partsOf({ ...BAR, ...plays }, 640, eight), new Set());
  expect(gives(plays, room)).toEqual([]);
  expect(gives({ ...plays, rubs: true }, room)).toEqual(['far']);
  expect(gives(plays, room - 10)).toEqual(['pencil']);
});

test('while something is drawn there is what takes it back, on the smallest phone too', () => {
  const game = { left: [hint, back], right: [resign], ask: true };
  for (const room of [300, 370, 640]) {
    const long = (rubs: boolean, given: ReturnType<typeof givesFor>) => lengthOf(partsOf({ ...BAR, ...game, rubs }, room, eight), given);
    const given = givesFor({ ...BAR, ...game, rubs: true }, room, eight);
    expect(long(true, given)).toBeLessThanOrEqual(room);
    expect(long(true, given)).toBeGreaterThan(long(false, given));
  }
});
