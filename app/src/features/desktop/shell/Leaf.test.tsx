/** Shift Enter on a page: from a row to the buttons under the board that are about it, and back. */
import { draw, press, type Drawn } from '../../../../dev/fake-page';
import { wear } from '../../../../dev/fake-styles';

import { act } from 'react';

import type { Encyclopedia, Path, PathStep, WalkSummary } from '@/api/types';

import { visit } from '../drive/actions';
import { provide } from '../resource';
import { START_FEN } from '../store/model';
import { Leaf } from './Leaf';

const picture = { fen: START_FEN, orientation: 'white', last_move: null } as const;
const note = (id: string, title: string) => ({ id, topic: 'first-steps', title, about: `About ${title}.`, level: 'beginner', has_board: true, board: picture }) as const;
const [PAWN, ROOK] = [note('first-steps/1-pawn', 'The pawn'), note('first-steps/2-rook', 'The rook')];
const book = { count: 2, topics: [{ id: 'first-steps', title: 'From the very beginning', about: 'Short lessons.', notes: [PAWN, ROOK] }] } as unknown as Encyclopedia;
/** A lesson, which has a board, and after it puzzles, which have none. */
const step = {
  id: 'rook', title: 'Move a rook', can: 'Move a rook.', minutes: 10, state: 'open', skipped: false, why: 'It is next.', progress: null, next: 0, board: null, notes: [],
  do: [{ kind: 'walk', label: 'The lesson: The rook', done: false, start: { note: ROOK.id, how: 'together' } }, { kind: 'puzzles', label: '8 puzzles: Fork', done: false, start: { count: 8 } }],
} as unknown as PathStep;
const path = { kind: 'path', level: 'new', title: 'From nothing to a whole game', says: '', now: 'rook', taught: [PAWN.id], steps: [step] } as unknown as Path;

let page: Drawn;
let bare: () => void;
beforeAll(() => {
  // The listeners of jsdom take only jsdom's own.
  globalThis.AbortController = window.AbortController;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = () => null;
  window.visualViewport = null;
  globalThis.fetch = () => new Promise(() => undefined);
  bare = wear('library.css');
});
beforeEach(() => {
  jest.useFakeTimers();
  provide('encyclopedia', book);
  provide('walks', [] as WalkSummary[]);
  provide('lessons', []);
  provide('path', path);
  provide('progress', { lessons: { due: [] } });
  provide('player', { level: { name: 'new' } });
  provide('games:newest', { games: [] });
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});
afterAll(() => bare());

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
async function open(at: string | null, hold: 'table' | 'phone' = 'table') {
  visit('lessons', at);
  page = draw(
    <div className="app" data-hold={hold}>
      <Leaf view="lessons" title="Lessons" size={400} boarded banded={false} phone={hold === 'phone'} typing={false} under={false} />
    </div>,
  );
  await pass(1000);
}
const row = (words: string) => [...page.box.querySelectorAll<HTMLElement>('.page [data-stop]')].find((one) => (one.getAttribute('aria-label') ?? one.textContent)!.includes(words))!;
const underBoard = () => page.box.querySelector('.under-board')!;
/** The keyboard comes to a row, and its board is there a moment later. */
async function goTo(words: string) {
  act(() => row(words).focus());
  await pass(200);
}
/** What has the focus, and whether the page left the key to it. */
const shiftEnter = () => {
  const left = press('Enter', { shiftKey: true });
  return [document.activeElement!.textContent, left];
};

test('it goes from the row on the board to its first button, and back to the row', async () => {
  await open('step:rook');
  await goTo('The rook');
  expect(row('The rook').getAttribute('aria-current')).toBe('true');
  expect(shiftEnter()).toEqual(['Start the lesson', false]);
  shiftEnter();
  expect(document.activeElement).toBe(row('The rook'));
});

test('back it goes to the row that is on the board now, and not to the one it was pressed on before', async () => {
  await open(null);
  await goTo('The pawn');
  shiftEnter();
  shiftEnter();
  expect(document.activeElement).toBe(row('The pawn'));
  await goTo('The rook');
  // As the Tab key comes there.
  act(() => underBoard().querySelector('button')!.focus());
  expect(shiftEnter()).toEqual([row('The rook').textContent, false]);
  await pass(200);
  expect(underBoard().querySelector('h2')!.textContent).toBe('The rook');
});

test('once the row is gone, and no other is on the board, the button keeps the key', async () => {
  await open('step:rook');
  await goTo('The rook');
  shiftEnter();
  await act(async () => provide('path', { ...path, steps: [{ ...step, do: [] }] }));
  expect(row('The rook')).toBeUndefined();
  expect(shiftEnter()).toEqual(['Start the lesson', true]);
});

test('a row that has nothing to show keeps the key, because the buttons there are about the row before it', async () => {
  await open('step:rook');
  await goTo('The rook');
  await goTo('Fork');
  expect(underBoard().textContent).toContain('The rook');
  expect(shiftEnter()).toEqual([row('Fork').textContent, true]);
});

test('the six pieces say which of them is on the board, and it goes to what can be done with that one', async () => {
  await open(null);
  await goTo('The pawn');
  expect(row('The pawn').getAttribute('aria-current')).toBe('true');
  expect(shiftEnter()).toEqual(['Look at it again', false]);
});

test('where the page has no room for the buttons under the board, a row keeps the key', async () => {
  await open('step:rook', 'phone');
  await goTo('The rook');
  expect(row('The rook').getAttribute('aria-current')).toBe('true');
  expect(shiftEnter()).toEqual([row('The rook').textContent, true]);
});
