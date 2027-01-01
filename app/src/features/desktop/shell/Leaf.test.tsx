/** Shift Enter on a page: from a row to the buttons under the board that are about it, and back. */
import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';
import { wear } from '../../../../dev/fake-styles';

import { act } from 'react';

import type { AiGame, Encyclopedia, Path, PathStep, WalkSummary } from '@/api/types';

import { visit } from '../drive/actions';
import { provide } from '../resource';
import { START_FEN, type LibraryView } from '../store/model';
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
  bare = wear('library.css');
});
beforeEach(() => {
  jest.useFakeTimers();
  globalThis.fetch = () => new Promise(() => undefined);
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
async function open(at: string | null, hold: 'table' | 'phone' = 'table', view: LibraryView = 'lessons') {
  visit(view, at);
  page = draw(
    <div className="app" data-hold={hold}>
      <Leaf view={view} title="A page" size={400} boarded banded={false} phone={hold === 'phone'} typing={false} under={false} />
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

describe('the game that is going on between two AIs', () => {
  const side = { id: 'stockfish-3', name: 'Stockfish, step 3', accuracy: 90, labels: {}, refused: 0 };
  const game = (id: string, status: AiGame['status'], result: string | null) =>
    ({ id, white: side, black: side, status, result, started_at: '2026-12-24T09:50:00Z', plies: 0, board: null, graph: null, turning_move: null, reviewed: 0, start_fen: START_FEN, thinking: null, moves: [] }) as unknown as AiGame;
  const live = () => page.box.querySelector<HTMLElement>('.live')!;
  const over = () => page.box.querySelector<HTMLElement>('[aria-label="Finished"] [data-stop]')!;
  const button = (name: string) => [...underBoard().querySelectorAll('button')].find((one) => one.textContent === name)!;
  const isRunningOnBoard = () => button('Pause it') !== undefined;
  /** The game that is over was on the board, and somebody went to its buttons and back. */
  beforeEach(async () => {
    const [runs, done] = [game('runs', 'playing', null), game('done', 'done', '1-0')];
    // It can have gone on, so it is asked for before it is put on the board.
    const answer = { ok: true, status: 200, headers: new Headers({ 'X-Chess-Build': 'b' }), json: async () => runs, text: async () => JSON.stringify(runs) } as unknown as Response;
    globalThis.fetch = (url) => (String(url).endsWith('/ai-games/runs') ? Promise.resolve(answer) : new Promise(() => undefined));
    for (const one of [runs, done]) provide(`ai-game:${one.id}`, one);
    provide('ai-games', { games: [runs, done], running: runs.id });
    provide('ai-players', { can_start: false, why_not: 'Not now.', efforts: [], players: [], defaults: { white: side.id, black: side.id, effort: 'medium' } });
    await open(null, 'table', 'ai');
    doing(() => over().focus());
    await pass(200);
    expect(shiftEnter()).toEqual(['Go through it', false]);
    shiftEnter();
    await pass(200);
    expect(document.activeElement).toBe(over());
  });

  test('has its buttons and the way back as every row has', async () => {
    doing(() => live().focus());
    await pass(200);
    expect(shiftEnter()).toEqual(['Watch', false]);
    shiftEnter();
    await pass(200);
    expect([document.activeElement === live(), isRunningOnBoard()]).toEqual([true, true]);
  });

  test('stays on the board when it was pointed at and paused, and Shift Enter leads to it', async () => {
    doing(() => live().dispatchEvent(Object.assign(new MouseEvent('pointermove', { bubbles: true }), { pointerType: 'mouse' })));
    await pass(200);
    doing(() => button('Pause it').click());
    expect(shiftEnter()).toEqual([live().textContent, false]);
    await pass(200);
    expect(isRunningOnBoard()).toBe(true);
  });
});
