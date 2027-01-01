import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { ON_BADGE } from '../board/GradeMark';
import * as format from '../format';
import { ICONS } from '../icons';
import type { Grade } from '../reviewModel';
import { extend } from '../store/line';
import { START_FEN, type Line } from '../store/model';
import type { Laid } from './branch';
import { MoveRows } from './MoveRows';

const UCIS = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 a7a6 f1e1 c5a7 h2h3 e8g8'.split(' ');
const played = (start: string, ucis: readonly string[]): Line => ucis.reduce((line, uci) => extend(line, uci, 'me')!, { start, moves: [], cursor: 0 } as Line);
const GAME = played(START_FEN, UCIS);
/** After 4.c3 Black tries two moves. */
const TRIED: Laid = { from: 7, start: GAME.moves[6]!.fen, moves: played(GAME.moves[6]!.fen, ['d7d6', 'd2d4']).moves, at: 1, point: null };
const grades: readonly (Grade | null)[] = UCIS.map((_, index) => (index === 3 ? 'blunder' : null));
const gradeAt = (index: number) => grades[index] ?? null;
const none = () => null;
const went = jest.fn();
const tried = jest.fn();
let page: Drawn;

const rows = (cursor: number, branch: Laid | null = null, moves = GAME.moves) => (
  <MoveRows line={{ start: START_FEN, moves, cursor }} branch={branch} gradeAt={gradeAt} tried={none} sentence="No moves yet" onGo={went} onTried={tried} />
);
/** Draws and looks while the page can be told that the sheet has found its size, or another one. */
function whenSized(looks: (finds: () => void) => void) {
  const before = globalThis.ResizeObserver;
  let found = () => {};
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      found = callback;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  try {
    looks(() => found());
  } finally {
    globalThis.ResizeObserver = before;
  }
}
beforeEach(() => {
  went.mockClear();
  tried.mockClear();
  // One move of each side in a row, as on a narrow sheet.
  jest.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ gridTemplateColumns: 'none' }) as CSSStyleDeclaration);
  globalThis.getComputedStyle = window.getComputedStyle;
});
afterEach(() => {
  page.end();
  jest.restoreAllMocks();
});

const stops = () => [...page.box.querySelectorAll<HTMLElement>('.ply')].filter((ply) => ply.tabIndex === 0);
const current = () => page.box.querySelector('[aria-current]')?.getAttribute('aria-label') ?? null;

test('the Tab key stops once: at the move on the board, or at the first one while there is none', () => {
  page = draw(rows(5));
  expect(current()).toBe('3. bishop c4');
  expect(stops().map((one) => one.getAttribute('aria-label'))).toEqual(['3. bishop c4']);
  page.again(rows(0));
  expect(current()).toBeNull();
  expect(stops().map((one) => one.getAttribute('aria-label'))).toEqual(['1. pawn e4']);
});

test('up and down go a row, and stop at both ends', () => {
  page = draw(rows(5));
  stops()[0]!.focus();
  expect(press('ArrowDown')).toBe(false);
  press('ArrowUp');
  expect(went.mock.calls).toEqual([[7], [3]]);
  page.again(rows(16));
  // The focus goes along with the move on the board.
  expect(document.activeElement).toBe(stops()[0]);
  press('ArrowDown');
  page.again(rows(1));
  press('ArrowUp');
  expect(went.mock.calls.slice(2)).toEqual([[16], [0]]);
  // Left and right are those of the page, and a key with Alt is another one.
  expect([press('ArrowLeft'), press('ArrowRight'), press('ArrowUp', { altKey: true })]).toEqual([true, true, true]);
});

test('on a wide sheet with two moves of each side in a row they go over both', () => {
  jest.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ gridTemplateColumns: '160px 160px' }) as CSSStyleDeclaration);
  globalThis.getComputedStyle = window.getComputedStyle;
  page = draw(rows(9));
  stops()[0]!.focus();
  press('ArrowDown');
  press('ArrowUp');
  expect(went.mock.calls).toEqual([[13], [5]]);
});

test('a row fades at an end that has moves out of sight behind it, and at no other', () => {
  page = draw(rows(5));
  const list = page.box.querySelector<HTMLElement>('[data-moves]')!;
  const at = (scrollTop: number, clientHeight = 100) => {
    for (const [name, value] of Object.entries({ scrollTop, clientHeight, scrollHeight: 300 })) Object.defineProperty(list, name, { value, configurable: true });
    doing(() => list.dispatchEvent(new Event('scroll', { bubbles: true })));
    return [list.hasAttribute('data-above'), list.hasAttribute('data-below')];
  };
  expect([at(0), at(90), at(200)]).toEqual([[false, true], [true, true], [true, false]]);
  expect(at(0, 300)).toEqual([false, false]);
});

test('a list with room for one row or two says so', () => {
  whenSized((finds) => {
    page = draw(rows(5));
    const list = page.box.querySelector<HTMLElement>('[data-moves]')!;
    for (const row of list.children) Object.defineProperty(row, 'offsetHeight', { value: 28 });
    // 12 of the height is over the first row and under the last.
    const few = (clientHeight: number) => {
      Object.defineProperty(list, 'clientHeight', { value: clientHeight, configurable: true });
      finds();
      return list.hasAttribute('data-few');
    };
    expect([40, 68, 95, 96, 300].map(few)).toEqual([true, true, true, false, false]);
  });
});

test('rows that a low sheet has moved go back once there is room, and stay where somebody has moved them', () => {
  whenSized((finds) => {
    page = draw(rows(9));
    const list = page.box.querySelector<HTMLElement>('[data-moves]')!;
    let height = 300;
    // As a browser does it: the row with the move on the board begins 112 under the first one.
    jest.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {
      list.scrollTop = Math.max(list.scrollTop, 112 + 28 - height);
    });
    const at = (next: number) => {
      height = next;
      finds();
      return list.scrollTop;
    };
    expect([at(300), at(60), at(100), at(300)]).toEqual([0, 80, 40, 0]);
    at(60);
    list.scrollTop = 90;
    expect([at(60), at(300)]).toEqual([90, 90]);
  });
});

test('in what is tried a press and the keys go along that, and the game has no move on the board', () => {
  page = draw(rows(7, TRIED));
  expect(current()).toBe('4... pawn d6');
  expect(stops()).toHaveLength(1);
  stops()[0]!.focus();
  press('ArrowDown');
  press('ArrowUp');
  expect(tried.mock.calls).toEqual([[2], [1]]);
  doing(() => [...page.box.querySelectorAll<HTMLElement>('.branch .ply')][1]!.click());
  expect(tried).toHaveBeenLastCalledWith(2);
  expect(went).not.toHaveBeenCalled();
});

test('a sheet with only a line that is shown, and no move of its own, can find another size', () => {
  whenSized((finds) => {
    page = draw(rows(0, { ...TRIED, from: 0 }, []));
    expect(finds).not.toThrow();
    expect(current()).toContain('pawn d6');
  });
});

test('a grade is said and marked', () => {
  page = draw(rows(4));
  const bad = page.box.querySelector('.ply.bad')!;
  expect(bad.getAttribute('aria-label')).toBe('2... knight c6, blunder');
  expect(bad.querySelector('em')!.textContent).toBe('??');
  // The name of its grade brings its colour, which is the same on the board and on the graph.
  expect(bad.classList.contains('blunder')).toBe(true);
});

test('a great move has its sign and keeps its colour, and a miss has a sign that is drawn', () => {
  const moves = GAME.moves.slice(0, 4);
  page = draw(<MoveRows line={{ start: START_FEN, moves, cursor: 3 }} branch={null} gradeAt={(index) => (['good', null, 'great', 'miss'] as const)[index] ?? null} tried={none} sentence={null} onGo={went} onTried={tried} />);
  const [great, miss] = [...page.box.querySelectorAll('.ply em')].map((sign) => sign.closest('.ply')!);
  expect([great!.getAttribute('aria-label'), great!.querySelector('em')!.textContent, great!.classList.contains('bad')]).toEqual(['2. knight f3, great', '!', false]);
  expect([miss!.getAttribute('aria-label'), miss!.classList.contains('bad'), miss!.classList.contains('miss')]).toEqual(['2... knight c6, miss', true, true]);
  expect('lines' in ON_BADGE.miss && ON_BADGE.miss.lines).toBe(miss!.querySelector('em svg path')!.getAttribute('d'));
});

test('a good move of a puzzle has a sign that is read without its colour, and is said', () => {
  const moves = GAME.moves.slice(0, 3);
  page = draw(<MoveRows line={{ start: START_FEN, moves, cursor: 3 }} branch={null} gradeAt={(index) => (index === 2 ? 'good-move' : null)} tried={none} sentence={null} onGo={went} onTried={tried} />);
  expect(current()).toBe('2. knight f3, good move');
  const [move] = [...page.box.querySelectorAll('.ply em')].map((mark) => mark.closest('.ply')!);
  expect(ICONS['thumbs-up']).toContain(move!.querySelector('em svg path')!.getAttribute('d'));
  expect(move!.classList.contains('bad')).toBe(false);
});

test('a step draws the row that it leaves and the one that it comes to, and no other', () => {
  const said = jest.spyOn(format, 'sayMove');
  page = draw(rows(8));
  expect(said.mock.calls.length).toBeGreaterThanOrEqual(GAME.moves.length);
  said.mockClear();
  page.again(rows(9));
  expect(current()).toBe('5. pawn d3');
  expect(new Set(said.mock.calls.map(([san]) => san)).size).toBeLessThanOrEqual(4);
  said.mockClear();
  // The same moves with the same one on the board: nothing at all.
  page.again(rows(9));
  expect(said).not.toHaveBeenCalled();
});

test('without a move there is a sentence, and the rows come with the first one', () => {
  page = draw(rows(0, null, []));
  expect(page.box.textContent).toBe('No moves yet');
  page.again(rows(1, null, GAME.moves.slice(0, 1)));
  expect(current()).toBe('1. pawn e4');
  expect(page.box.textContent).not.toContain('No moves yet');
  // The same in a puzzle that Black begins.
  const black = played('r1b1r1k1/ppq2ppp/2p5/4n3/3p4/1B4P1/PPP1NP1P/R2QR1K1 b - - 0 18', ['e5f3', 'g1g2']);
  const from = (cursor: number) => <MoveRows line={{ ...black, moves: black.moves.slice(0, cursor), cursor }} branch={null} gradeAt={none} tried={none} sentence="Black to play and win" onGo={went} onTried={tried} />;
  page.again(from(0));
  expect(page.box.textContent).toBe('Black to play and win');
  page.again(from(1));
  expect([current(), stops().length]).toEqual(['18... knight f3, check', 1]);
  page.again(from(2));
  expect([current(), stops().length]).toEqual(['19. king g2', 1]);
});
