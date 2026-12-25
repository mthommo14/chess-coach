// What stands on each square of a board, read from the pictures on the page and from where they are, against the rules of
// chess. A FEN that is handed over right says nothing yet about what a person sees.
import { Chess } from 'chess.js';

import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import type { Color } from '@/api/types';

import { DEFAULT_APPEARANCE, PIECE_SETS, setAppearance } from '../appearance';
import { Diagram } from '../coach/Diagram';
import { SmallBoard } from '../Mini';
import { START_FEN } from '../store/model';
import { DeskBoard, type DeskBoardProps } from './DeskBoard';
import { pieceUrl } from './pieces';

const CODES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'] as const;
type Men = Readonly<Record<string, string>>;

/** Where the pieces of a position are, by the rules of chess. */
const placed = (fen: string): Men => Object.fromEntries(new Chess(fen).board().flat().flatMap((one) => (one ? [[one.square, one.color + one.type.toUpperCase()]] : [])));
const squareAt = (col: number, row: number, turned: boolean) => (turned ? `${'hgfedcba'[col]}${row + 1}` : `${'abcdefgh'[col]}${8 - row}`);
/** Which piece a picture is of, by its file, in the set that is worn. */
const codeIn = (url: string | null) => CODES.find((code) => PIECE_SETS.some((set) => pieceUrl(set, code) === url)) ?? `no piece: ${url}`;

const SIZE = 640;
/** The first piece that each picture on the page was. A picture never becomes another: until that is there it is the old one. */
let first: WeakMap<Element, string>;

function seen(pictures: readonly (readonly [Element, string, string])[]): Men {
  const men: Record<string, string> = {};
  for (const [picture, square, url] of pictures) {
    const code = codeIn(url);
    if (!first.has(picture)) first.set(picture, code);
    const was = first.get(picture)!;
    men[square] = [men[square], was === code ? code : `${was} until ${code} is there`].filter(Boolean).join(' and ');
  }
  return men;
}

const onBoard = ({ box }: Drawn, turned = false): Men =>
  seen(
    [...box.querySelectorAll<HTMLElement>('.pc:not(.taken)')].map((piece) => {
      const [x, y] = piece.style.transform.match(/-?[\d.]+/g)!.map((at) => (Number(at) * 8) / SIZE);
      const picture = piece.querySelector('img')!;
      return [picture, squareAt(x!, y!, turned), picture.getAttribute('src')!] as const;
    }),
  );
const inPicture = ({ box }: Drawn, turned = false): Men =>
  seen([...box.querySelectorAll('image')].map((picture) => [picture, squareAt(Number(picture.getAttribute('x')), Number(picture.getAttribute('y')), turned), picture.getAttribute('href')!] as const));

const board = (fen: string, more: Partial<DeskBoardProps> = {}) => <DeskBoard fen={fen} orientation="white" size={SIZE} interactive onMove={() => undefined} {...more} />;

/** Every piece that is moved by itself, so that a test can say when that is over. */
let ways: { readonly on: Element; readonly cancel: jest.Mock }[];

beforeEach(() => {
  first = new WeakMap();
  ways = [];
  setAppearance(DEFAULT_APPEARANCE);
  Element.prototype.animate = function animate(this: Element) {
    const way = { on: this, cancel: jest.fn() };
    ways.push(way);
    return way as unknown as Animation;
  };
});

/** A dice that falls the same way each time. */
function dice(seed: number) {
  let at = seed;
  return (sides: number) => {
    at = (at * 1103515245 + 12345) % 2147483648;
    return Math.floor((at / 2147483648) * sides);
  };
}

/** A game of chance that is long enough for pawns to get to the other side, and which likes what is rare. */
function gameOf(roll: (sides: number) => number): readonly string[] {
  const chess = new Chess();
  const fens = [START_FEN];
  while (!chess.isGameOver() && fens.length < 220) {
    const moves = chess.moves({ verbose: true });
    const rare = moves.filter((move) => move.promotion || move.isEnPassant() || move.isKingsideCastle() || move.isQueensideCastle());
    const pawns = moves.filter((move) => move.piece === 'p');
    const from = rare.length > 0 && roll(2) === 0 ? rare : pawns.length > 0 && roll(2) === 0 ? pawns : moves;
    chess.move(from[roll(from.length)]!);
    fens.push(chess.fen());
  }
  return fens;
}

test('along whole games, on, back, by jumps and turned over, each square has the piece that the rules put there', () => {
  const roll = dice(20);
  let promoted = 0;
  for (let game = 0; game < 6; game += 1) {
    const fens = gameOf(roll);
    promoted += fens.filter((fen, at) => at > 0 && ['Q', 'R', 'B', 'N'].some((piece) => [piece, piece.toLowerCase()].some((letter) => fen.split(' ')[0]!.split(letter).length > fens[at - 1]!.split(' ')[0]!.split(letter).length))).length;
    const course = {};
    let turned = false;
    const props = (): Partial<DeskBoardProps> => ({ course, orientation: (turned ? 'black' : 'white') satisfies Color });
    const page = draw(board(fens[0]!, props()));
    const show = (at: number) => {
      page.again(board(fens[at]!, props()));
      expect(onBoard(page, turned)).toEqual(placed(fens[at]!));
    };
    for (let at = 0; at < fens.length; at += 1) show(at);
    for (let at = fens.length - 1; at >= 0; at -= 3) show(at);
    for (let jump = 0; jump < 25; jump += 1) {
      turned = roll(4) === 0 ? !turned : turned;
      show(roll(fens.length));
    }
    page.end();
  }
  expect(promoted).toBeGreaterThan(20);
});

test.each([
  ['a pawn takes and becomes a knight', '1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7b8n'],
  ['a pawn goes on and becomes a queen', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q'],
  ['a pawn is taken in passing', '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', 'e5d6'],
  ['a king castles long', 'r3k3/8/8/8/8/8/8/4K3 b q - 0 1', 'e8c8'],
])('%s, and it is taken back', (_, fen, uci) => {
  const chess = new Chess(fen);
  chess.move(uci);
  const page = draw(board(fen));
  for (const now of [chess.fen(), fen, chess.fen()]) {
    page.again(board(now));
    expect(onBoard(page)).toEqual(placed(now));
  }
  page.end();
});

test('from one puzzle to the next a knight that is left over does not stand where there is a queen now', () => {
  const [before, after] = ['3nk3/8/8/8/8/8/8/N3K3 w - - 0 1', '3qk3/8/8/8/8/8/8/Q3K3 w - - 0 1'];
  const page = draw(board(before));
  expect(onBoard(page)).toEqual(placed(before));
  page.again(board(after));
  expect(onBoard(page)).toEqual({ a1: 'wQ', d8: 'bQ', e1: 'wK', e8: 'bK' });
  page.end();
});

test.each([
  ['a small board', (fen: string, flip: boolean) => <SmallBoard fen={fen} flip={flip} />],
  ['a printed diagram', (fen: string, flip: boolean) => <Diagram of={{ fen, flip, last: null, arrows: [], squares: [] }} />],
])('%s has them too, in every set, also when it shows another position', (_, show) => {
  const fens = gameOf(dice(4));
  const page = draw(show(START_FEN, false));
  for (const pieces of PIECE_SETS) {
    doing(() => setAppearance({ pieces }));
    for (const fen of [fens[30]!, fens[90]!, fens.at(-1)!, START_FEN]) {
      for (const flip of [false, true]) {
        page.again(show(fen, flip));
        expect(inPicture(page, flip)).toEqual(placed(fen));
      }
    }
  }
  page.end();
});

test.each([
  ['the board', board('4k3/8/8/8/8/8/8/Q3K3 w - - 0 1'), 'img', 'src'],
  ['a diagram', <Diagram key="d" of={{ fen: '4k3/8/8/8/8/8/8/Q3K3 w - - 0 1', flip: false, last: null, arrows: [], squares: [] }} />, 'image', 'href'],
])('a piece whose file does not come is still there on %s, as the app has it itself', (_, shown, tag, name) => {
  const page = draw(shown);
  const queen = [...page.box.querySelectorAll(tag)].find((picture) => codeIn(picture.getAttribute(name)) === 'wQ')!;
  doing(() => queen.dispatchEvent(new Event('error')));
  expect(queen.getAttribute(name)).toBe(pieceUrl('classic', 'wQ'));
  page.end();
});

test('a wrong move that is still on its way back stops as soon as the board shows another position', () => {
  const [puzzle, next] = ['4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1', '4k3/8/8/8/8/8/2R5/4K3 w - - 0 1'];
  const page = draw(board(puzzle));
  const press = (square: string) => {
    const [x, y] = ['abcdefgh'.indexOf(square[0]!) * 80 + 40, (8 - Number(square[1])) * 80 + 40];
    doing(() => page.box.querySelector('.desk')!.dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y }), { pointerId: 1, pointerType: 'mouse' })));
    doing(() => page.box.querySelector('.desk')!.dispatchEvent(Object.assign(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: x, clientY: y }), { pointerId: 1, pointerType: 'mouse' })));
  };
  HTMLElement.prototype.setPointerCapture = () => undefined;
  press('c3');
  press('d5');
  page.again(board(puzzle, { refused: 1 }));
  expect(ways.map(({ on }) => on.getAttribute('data-on'))).toEqual(['c3', 'd5']);
  expect(ways.every(({ cancel }) => cancel.mock.calls.length === 0)).toBe(true);
  page.again(board(next, { refused: 1 }));
  expect(ways.every(({ cancel }) => cancel.mock.calls.length === 1)).toBe(true);
  page.end();
});
