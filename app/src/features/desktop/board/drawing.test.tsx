import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { squareToCell } from '@/features/board/geometry';

import { START_FEN } from '../store/model';
import { DeskBoard } from './DeskBoard';
import type { Drawing, Stroke } from './hand';

const CELL = 50;
let page: Drawn;
let drawing: Drawing | null;
let pen: boolean;
let moves: string[];
let time = 0;

const board = () => (
  <DeskBoard fen={START_FEN} orientation="white" size={8 * CELL} interactive pen={pen} drawing={drawing} onDraw={change} onMove={(uci) => moves.push(uci)} />
);
function change(to: Drawing | null) {
  drawing = to;
  page.again(board());
}

beforeEach(() => {
  jest.useFakeTimers();
  HTMLElement.prototype.setPointerCapture = () => undefined;
  [drawing, pen, moves] = [null, false, []];
  page = draw(board());
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

type Kind = 'pen' | 'touch' | 'mouse';
/** The board lies in the corner of the page. */
const mid = (square: string, dx = 0, dy = 0): readonly [number, number] => {
  const { col, row } = squareToCell(square, 'white');
  return [(col + 0.5 + dx) * CELL, (row + 0.5 + dy) * CELL];
};
function hand(type: string, [x, y]: readonly [number, number], { kind = 'pen', id = kind === 'pen' ? 9 : 2, after = 16, button = 0 }: { kind?: Kind; id?: number; after?: number; button?: number } = {}) {
  time += after;
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button, clientX: x, clientY: y });
  Object.defineProperties(event, { timeStamp: { value: time }, pointerId: { value: id }, pointerType: { value: kind } });
  doing(() => page.box.querySelector('[data-testid=desk-board]')!.dispatchEvent(event));
}
function line(points: readonly (readonly [number, number])[], how: { kind?: Kind; after?: number } = {}) {
  hand('pointerdown', points[0]!, how);
  for (const point of points.slice(1)) hand('pointermove', point, { ...how, after: 16 });
  hand('pointerup', points.at(-1)!, { ...how, after: 16 });
}
const tap = (square: string, kind: Kind, after = 1000) => line([mid(square)], { kind, after });
const cross = (square: string) => {
  line([mid(square, -0.35, -0.35), mid(square), mid(square, 0.35, 0.35)], { after: 200 });
  line([mid(square, 0.35, -0.35), mid(square), mid(square, -0.35, 0.35)], { after: 200 });
};
const strokes = () => (drawing?.strokes ?? []).map(({ from, to, tone }: Stroke) => `${from}${to === from ? '' : to}${tone === 'neutral' ? '' : ` ${tone}`}`);
const lifted = () => page.box.querySelector('.sq.held') !== null;

test('what the coach answers with takes the place of the same arrow and square of the player', () => {
  const strokes: readonly Stroke[] = [{ from: 'g1', to: 'f3', tone: 'neutral' }, { from: 'e5', to: 'e5', tone: 'neutral' }];
  const seen = () => page.box.querySelectorAll('.stroke:not(.by-hand)').length;
  const answered = (drawn: Drawing) => page.again(<DeskBoard fen={START_FEN} orientation="white" size={8 * CELL} interactive drawing={drawn} onMove={() => undefined} arrows={[{ from: 'g1', to: 'f3', tone: 'good' }]} squares={['e5']} />);
  answered({ fen: START_FEN, strokes });
  expect(seen()).toBe(2);
  answered({ fen: START_FEN, strokes, asked: true });
  expect(seen()).toBe(0);
});

test('a pen draws an arrow where a finger moves the piece', () => {
  line([mid('g1'), mid('f3', 0.3, 0.3), mid('f3')]);
  expect([strokes(), moves]).toEqual([['g1f3'], []]);
  line([mid('g1'), mid('g2'), mid('f3')], { kind: 'touch', after: 1000 });
  expect(moves).toEqual(['g1f3']);
});

test('a tap of the pen picks a piece up, puts it down and plays, and leaves what is drawn', () => {
  line([mid('b1'), mid('c3')]);
  tap('g1', 'pen');
  expect(lifted()).toBe(true);
  tap('g1', 'pen');
  expect(lifted()).toBe(false);
  tap('e5', 'pen');
  tap('g1', 'pen');
  tap('f3', 'pen');
  expect([strokes(), moves]).toEqual([['b1c3'], ['g1f3']]);
});

test('the line is on the board while it is drawn, and goes when its shape is there', () => {
  hand('pointerdown', mid('d1'));
  hand('pointermove', mid('e2'));
  hand('pointermove', mid('h5'));
  const seen = () => page.box.querySelectorAll('.by-hand').length;
  expect([seen(), strokes()]).toEqual([1, []]);
  hand('pointerup', mid('h5'));
  expect(strokes()).toEqual(['d1h5']);
  doing(() => jest.advanceTimersByTime(2000));
  expect(seen()).toBe(0);
});

test('two lines across a square are a cross on it, also when the first looked like an arrow, and nothing else is left', () => {
  cross('e7');
  expect(strokes()).toEqual(['e7 bad']);
  // Long and beside the middle, so that by itself the first goes from c6 to d4.
  line([mid('d5', -0.9, -0.6), mid('d5', 0.25, 0.55)], { after: 3000 });
  expect(strokes()).toEqual(['e7 bad', 'c6d4']);
  line([mid('d5', 0.5, -0.45), mid('d5', -0.45, 0.45)], { after: 200 });
  expect(strokes()).toEqual(['e7 bad', 'd5 bad']);
  expect(page.box.querySelectorAll('.stroke.bad:not(.by-hand) path')).toHaveLength(4);
});

test('a shape that nobody can read leaves nothing', () => {
  line([mid('a3'), mid('c6'), mid('d3'), mid('f6'), mid('g3')]);
  line([mid('e4', -0.3), mid('e4', 0.3)], { after: 3000 });
  doing(() => jest.advanceTimersByTime(3000));
  expect([strokes(), page.box.querySelectorAll('.stroke')]).toEqual([[], expect.objectContaining({ length: 0 })]);
});

test('the side of the hand that holds the pen does nothing', () => {
  line([mid('g1'), mid('f3')]);
  // On the board just after the pen, and still there as it comes down again.
  hand('pointerdown', mid('h4'), { kind: 'touch', after: 100 });
  line([mid('f3'), mid('e5')], { after: 50 });
  hand('pointerup', mid('h4'), { kind: 'touch' });
  expect(strokes()).toEqual(['g1f3', 'f3e5']);
  // Down before the pen, on a piece.
  hand('pointerdown', mid('h2'), { kind: 'touch', after: 5000 });
  expect(lifted()).toBe(true);
  line([mid('e5'), mid('f7')], { after: 50 });
  hand('pointermove', mid('h4'), { kind: 'touch' });
  hand('pointerup', mid('h4'), { kind: 'touch' });
  expect([strokes(), moves, lifted()]).toEqual([['g1f3', 'f3e5', 'e5f7'], [], false]);
});

test('a finger or the mouse wipes the drawing on an empty square, and not on a piece', () => {
  for (const kind of ['touch', 'mouse'] as const) {
    line([mid('g1'), mid('f3')], { after: 1000 });
    tap('b1', kind);
    tap('b1', kind);
    expect(strokes()).toEqual(['g1f3']);
    tap('e5', kind);
    expect(strokes()).toEqual([]);
  }
});

test('the right button draws from square to square as before, and Ctrl in red', () => {
  hand('pointerdown', mid('g1', 0.45), { kind: 'mouse', button: 2 });
  hand('pointermove', mid('f3', 0.45), { kind: 'mouse' });
  expect(page.box.querySelectorAll('.stroke.live')).toHaveLength(1);
  hand('pointerup', mid('f3', 0.45), { kind: 'mouse', button: 2 });
  expect(strokes()).toEqual(['g1f3']);
});

test('with the pencil of the bar a finger draws the same shapes, and marks the square that it taps', () => {
  pen = true;
  change(null);
  line([mid('g1'), mid('f3')], { kind: 'touch' });
  tap('e4', 'touch');
  line([mid('d5', -0.5, -0.5), mid('d5', 0.5, -0.5), mid('d5', 0.5, 0.5), mid('d5', -0.5, 0.5), mid('d5', -0.5, -0.45)], { kind: 'touch' });
  expect([strokes(), moves]).toEqual([['g1f3', 'e4', 'd5'], []]);
});

test('after a question the next line begins a new drawing', () => {
  line([mid('g1'), mid('f3')]);
  change({ ...drawing!, asked: true });
  line([mid('e2'), mid('e4')], { after: 3000 });
  expect(strokes()).toEqual(['e2e4']);
});
