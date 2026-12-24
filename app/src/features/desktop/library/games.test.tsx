/** The table of games, in a document: three thousand of them, and one goes down it with the keys. */
import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { api } from '@/api/client';
import type { GameRow } from '@/api/types';

import { AT_ONCE, EVERY, NOT_COUNTED, pageKey } from '../games';
import { provide } from '../resource';
import { Games } from './Games';
import { GameTable } from './games/GameTable';
import { ROW } from './games/table';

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

test('somebody without games of their own is told so only once it is known that there are none against Stockfish either', () => {
  jest.spyOn(api, 'games').mockReturnValue(new Promise(() => undefined));
  provide(pageKey(EVERY, 0), { games: [], total: 0 });
  drawn = draw(<div className="scroll"><Games /></div>);
  expect(drawn.box.textContent).not.toContain('No games yet');
  doing(() => provide(pageKey(NOT_COUNTED, 0), { games: [], total: 0 }));
  expect(drawn.box.textContent).toContain('No games yet');
  doing(() => provide(pageKey(NOT_COUNTED, 0), { games: [{ ...game(1), opponent: 'Stockfish, step 1' }], total: 1 }));
  expect(drawn.box.textContent).toContain('1 game against Stockfish.');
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
