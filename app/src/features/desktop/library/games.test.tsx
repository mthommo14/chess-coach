/** The table of games, in a document: three thousand of them, and one goes down it with the keys. */
import { doing, draw, press, write, type Drawn } from '../../../../dev/fake-page';

import * as React from 'react';

import { api } from '@/api/client';
import type { GameRow } from '@/api/types';

import { AT_ONCE, EVERY, NOT_COUNTED, pageKey } from '../games';
import { provide } from '../resource';
import { lineFrom } from '../store/line';
import { freeBoard, START_FEN } from '../store/model';
import { gameFrom, resign } from '../store/play';
import { workspace } from '../store/workspace';
import { Games } from './Games';
import { GameTable } from './games/GameTable';
import { ROW } from './games/table';

let mockBack = false;
jest.mock('../shell/history', () => ({ ...jest.requireActual<object>('../shell/history'), wentBack: () => mockBack }));

const TOTAL = 3000;
const HEIGHT = 700;

const game = (at: number) =>
  ({
    id: `g${at}`, players: null, opponent: `example_player_${at}`, opponent_rating: 1000, color: 'white', outcome: 'won', result: 'checkmated',
    opening: 'Italian Game', accuracy: null, graph: null, ended_at: '2026-12-01T10:00:00Z', time_class: 'rapid', analysed: false, board: null,
  }) as unknown as GameRow;

let drawn: Drawn;
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => HEIGHT });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
  // The page stands where it is scrolled to.
  HTMLElement.prototype.getBoundingClientRect = function place(this: HTMLElement) {
    const top = this.matches('.all') ? -this.closest('.scroll')!.scrollTop : 0;
    return { top, bottom: top, left: 0, right: 800, width: 800, height: 0, x: 0, y: top, toJSON: () => null };
  };
});
beforeEach(() => {
  jest.useFakeTimers();
  for (const page of [0, 1, 59]) provide(pageKey(EVERY, page), { games: Array.from({ length: AT_ONCE }, (_, at) => game(page * AT_ONCE + at)), total: TOTAL });
});
afterEach(() => {
  drawn.end();
  jest.useRealTimers();
});

function table() {
  const pointed: string[] = [];
  const opened: string[] = [];
  const sorted: string[] = [];
  drawn = draw(
    <div className="scroll">
      <div className="page">
        <GameTable
          asked={EVERY} order={EVERY} total={TOTAL} old={false} shown={null} jobs={[]} start={{ top: 0, row: 0 }} handle={null}
          onSort={(sort) => sorted.push(sort)} onPoint={({ id }) => pointed.push(id)} onOpen={({ id }) => opened.push(id)} onLeft={() => undefined}
        />
      </div>
    </div>,
  );
  return { pointed, opened, sorted, rows: () => drawn.box.querySelectorAll('.game').length, on: () => Number((document.activeElement as HTMLElement).dataset.stop) };
}

test('of three thousand games only those in sight are drawn, and the table is as high as all of them', () => {
  const { rows } = table();
  expect(rows()).toBeLessThan(40);
  expect(drawn.box.querySelector<HTMLElement>('.all')!.style.height).toBe(`${TOTAL * ROW}px`);
  expect(drawn.box.querySelector('[role=table]')!.getAttribute('aria-rowcount')).toBe(String(TOTAL + 1));
});

test('the arrow keys lead into the table and down it, and the board follows', () => {
  const { pointed, on } = table();
  press('ArrowDown');
  expect(on()).toBe(0);
  press('ArrowDown');
  press('ArrowDown');
  doing(() => jest.advanceTimersByTime(200));
  expect(on()).toBe(2);
  expect(pointed.at(-1)).toBe('g2');
  // Those that were passed over were not shown.
  expect(pointed).not.toContain('g1');
});

test('the last row is one key away, and keeps the focus', () => {
  const { on, rows } = table();
  press('ArrowDown');
  press('End');
  doing(() => jest.advanceTimersByTime(200));
  expect(on()).toBe(TOTAL - 1);
  expect(rows()).toBeLessThan(40);
  press('ArrowUp');
  expect(on()).toBe(TOTAL - 2);
  press('Home');
  expect(on()).toBe(0);
});

test('the wheel does not take the focus from the row one is at', () => {
  const { on } = table();
  press('ArrowDown');
  const scroll = drawn.box.querySelector('.scroll')!;
  doing(() => {
    scroll.scrollTop = 1500 * ROW;
    scroll.dispatchEvent(new Event('scroll'));
  });
  expect(on()).toBe(0);
  press('ArrowDown');
  expect(on()).toBe(1);
});

test('a lost game against Stockfish that waits is not among those that were won', () => {
  for (const ask of ['games', 'game', 'player'] as const) jest.spyOn(api, ask).mockReturnValue(new Promise<never>(() => undefined));
  provide(pageKey({ ...EVERY, outcome: 'won' }, 0), { games: [game(0)], total: 1 });
  provide(pageKey({ ...EVERY, outcome: 'lost' }, 0), { games: [], total: 0 });
  doing(() => workspace.change((board) => resign({ ...gameFrom(board.id, { level: 3 }), line: lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'e7e5' }], 'me') })));
  drawn = draw(<div className="scroll"><Games /></div>);
  const choose = (name: string) => doing(() => [...drawn.box.querySelectorAll<HTMLElement>('.seg button')].find((one) => one.textContent === name)!.click());
  expect(drawn.box.textContent).toContain('Lost to Stockfish, step 3');
  choose('Won');
  expect(drawn.box.textContent).toContain('1 game you won.');
  expect(drawn.box.textContent).not.toContain('Against Stockfish');
  choose('Lost');
  expect(drawn.box.textContent).toContain('Lost to Stockfish, step 3');
  choose('All');
  doing(() => workspace.change((board) => freeBoard(board.id)));
});

test('somebody without games of their own is told so only once it is known that there are none against Stockfish either', () => {
  for (const ask of ['games', 'game', 'player'] as const) jest.spyOn(api, ask).mockReturnValue(new Promise<never>(() => undefined));
  provide(pageKey(EVERY, 0), { games: [], total: 0 });
  drawn = draw(<div className="scroll"><Games /></div>);
  expect(drawn.box.textContent).not.toContain('No games yet');
  doing(() => provide(pageKey(NOT_COUNTED, 0), { games: [], total: 0 }));
  expect(drawn.box.textContent).toContain('No games yet');
  doing(() => provide(pageKey(NOT_COUNTED, 0), { games: [{ ...game(1), opponent: 'Stockfish, step 1' }], total: 1 }));
  expect(drawn.box.textContent).toContain('1 game against Stockfish.');
});

test('once their own games are here the page shows those, also when it was left before they came', () => {
  for (const ask of ['games', 'game', 'player'] as const) jest.spyOn(api, ask).mockReturnValue(new Promise<never>(() => undefined));
  const page = () => (drawn = draw(<div className="scroll"><Games /></div>));
  const today = () => drawn.box.querySelector('.today')?.textContent;
  provide(pageKey(EVERY, 0), { games: [], total: 0 });
  provide(pageKey(NOT_COUNTED, 0), { games: [{ ...game(1), opponent: 'Stockfish, step 1' }], total: 1 });
  page();
  expect(today()).toBe('1 game against Stockfish.');
  drawn.end();
  page();
  expect(today()).toBe('1 game against Stockfish.');
  doing(() => provide(pageKey(EVERY, 0), { games: [game(0), game(2)], total: 2 }));
  expect(today()).toMatch(/^2 games/);
  drawn.end();
  page();
  expect(today()).toMatch(/^2 games/);
});

test('the field keeps what is typed into it when nothing fits for a moment, after one came back to the table', () => {
  for (const ask of ['games', 'game', 'player'] as const) jest.spyOn(api, ask).mockReturnValue(new Promise<never>(() => undefined));
  const page = () => (drawn = draw(<div className="scroll"><Games /></div>));
  const scroll = () => drawn.box.querySelector('.scroll')!;
  page();
  doing(() => {
    scroll().scrollTop = 60 * ROW;
    scroll().dispatchEvent(new Event('scroll'));
  });
  press('ArrowDown');
  doing(() => jest.advanceTimersByTime(200));
  drawn.end();
  mockBack = true;
  page();
  const field = drawn.box.querySelector<HTMLInputElement>('.find input')!;
  const type = (text: string, total: number) => {
    provide(pageKey({ ...EVERY, words: text }, 0), { games: total > 0 ? [game(0)] : [], total });
    write(field, text);
    doing(() => jest.advanceTimersByTime(300));
  };
  field.focus();
  type('Samx', 0);
  expect(drawn.box.querySelector('[role=table]')).toBeNull();
  type('Sam', 1);
  expect(drawn.box.querySelector('[role=table]')).not.toBeNull();
  expect(document.activeElement).toBe(field);
  mockBack = false;
});

test('somebody who has only a pasted game of others is told whose win it was, and always finds the way back to it', () => {
  for (const ask of ['games', 'game', 'player'] as const) jest.spyOn(api, ask).mockReturnValue(new Promise<never>(() => undefined));
  Object.assign(HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined });
  const button = (words: string) => [...drawn.box.querySelectorAll<HTMLElement>('button')].find((one) => one.textContent === words)!;
  const today = () => drawn.box.querySelector('.today')?.textContent;
  provide(pageKey(EVERY, 0), { games: [], total: 0 });
  provide(pageKey(NOT_COUNTED, 0), { games: [{ ...game(1), players: 'Alex against Sam', yours: false }], total: 1 });
  provide(pageKey({ ...NOT_COUNTED, outcome: 'won' }, 0), { games: [{ ...game(1), players: 'Alex against Sam', yours: false }], total: 1 });
  provide(pageKey({ ...NOT_COUNTED, outcome: 'lost' }, 0), { games: [], total: 0 });
  drawn = draw(<div className="scroll"><Games /></div>);
  expect(today()).toBe('1 game of others.');
  doing(() => button('Won').click());
  expect(today()).toBe('1 game of others that our side won.');
  doing(() => button('Lost').click());
  expect(today()).toBe('No games against Stockfish or of others that our side lost.');
  doing(() => button('All games').click());
  expect(today()).toBe('1 game of others.');
  doing(() => button('Every speed').click());
  expect(today()).toBe('No games of your own yet.');
  doing(() => button('All games').click());
  expect(today()).toBe('1 game of others.');
});

test('a head sorts, and a row opens its game', () => {
  const { opened, sorted } = table();
  const click = (what: Element) => doing(() => what.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  click([...drawn.box.querySelectorAll('.heads button')].find((one) => one.textContent === 'Accuracy')!);
  expect(sorted).toEqual(['accuracy']);
  click(drawn.box.querySelector('[data-stop="3"]')!);
  expect(opened).toEqual(['g3']);
});

test('a press on the name of the opening opens the game too, and the row has the focus', () => {
  const { opened, on } = table();
  const name = drawn.box.querySelector('[data-row="4"] [data-tip="Italian Game"]')!;
  for (const type of ['mousedown', 'click']) doing(() => name.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })));
  expect(opened).toEqual(['g4']);
  expect(on()).toBe(4);
});

describe('a page of games that is loaded again', () => {
  const LOST = { ...EVERY, outcome: 'lost' } as const;
  const lost = { games: [70, 80].map((at) => ({ ...game(at), outcome: 'lost' })), total: 2 };
  const every = { games: [game(0), game(1)], total: 2 };

  /** The app from its beginning, in the window that was there before. The server has the same games as then. */
  function load() {
    jest.resetModules();
    // The document draws with the React that is here already.
    jest.doMock('react', () => React);
    jest.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => undefined));
    const resource = jest.requireActual<typeof import('../resource')>('../resource');
    resource.provide(pageKey(EVERY, 0), every);
    resource.provide(pageKey(LOST, 0), lost);
    const page = jest.requireActual<typeof import('./Games')>('./Games');
    drawn = draw(<div className="scroll"><page.Games /></div>);
  }
  const chosen = () => drawn.box.querySelector('.seg [aria-checked="true"]')!.textContent;
  const choose = (name: string) => doing(() => [...drawn.box.querySelectorAll<HTMLElement>('.seg button')].find((one) => one.textContent === name)!.click());
  const lit = () => drawn.box.querySelector('.game.on')?.textContent;

  beforeEach(() => window.sessionStorage.clear());

  test('has the list that was asked for, from the first drawing on, and its first game on the board', () => {
    load();
    expect(chosen()).toBe('All');
    choose('Lost');
    expect(lit()).toContain('example_player_70');
    drawn.end();
    load();
    expect(chosen()).toBe('Lost');
    expect(drawn.box.textContent).toContain('2 games you lost.');
    expect(drawn.box.querySelectorAll('.game')).toHaveLength(2);
    expect(lit()).toContain('example_player_70');
  });

  test('has all of them again once that was asked for', () => {
    load();
    choose('Lost');
    choose('All');
    drawn.end();
    load();
    expect(chosen()).toBe('All');
    expect(lit()).toContain('example_player_0');
  });

  test('has all of them when what was kept cannot be read', () => {
    for (const kept of ['{"outcome":', '{"outcome":"stolen","kind":7,"words":null,"sort":"price"}']) {
      window.sessionStorage.setItem('chess-coach.games.v1', kept);
      load();
      expect(chosen()).toBe('All');
      expect(drawn.box.querySelector('.filter')!.textContent).toContain('Every speed');
      expect(lit()).toContain('example_player_0');
      drawn.end();
    }
    load();
  });
});
