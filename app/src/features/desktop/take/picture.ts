// A picture of the board as it is on show: its colours and pieces, the last move, the arrows, and a line under it that says
// where the game is. It is drawn from what the board is, so it is the same on a phone where the talk covers the board.
import type { BoardArrow } from '@/api/types';
import { isLightSquare, squareToCell } from '@/features/board/geometry';
import { checkSquare, diffPieces } from '@/features/board/pieces';

import { appearance } from '../appearance';
import { arrowShape } from '../board/arrows';
import { overlayOf } from '../board/overlay';
import { pieceUrl } from '../board/pieces';
import { shownFen, shownMove } from '../store/line';
import type { Board } from '../store/model';
import { underPicture } from './take';

/** Large enough to be read on any screen it is sent to, and a whole number of pixels for each square. */
const CELL = 150;
const SIDE = CELL * 8;
const FOOT = 84;
const PAD = 28;
/** As the board draws them, in squares. */
const EDGE = 0.027;

const FILES = 'abcdefgh';
const SQUARES = [...FILES].flatMap((file) => [1, 2, 3, 4, 5, 6, 7, 8].map((rank) => `${file}${rank}`));

/** A colour as the page has it now, in its theme and that of the thread. */
function colours() {
  const page = getComputedStyle(document.documentElement);
  const board = document.querySelector('.board-wrap');
  const own = board ? getComputedStyle(board) : page;
  return (name: string, otherwise = '#000') => (own.getPropertyValue(name) || page.getPropertyValue(name)).trim() || otherwise;
}

async function load(url: string): Promise<HTMLImageElement> {
  const image = new Image(CELL, CELL);
  image.src = url;
  await image.decode();
  return image;
}

/** The board as a PNG. */
export async function pictureOf(board: Board): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE + FOOT;
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('no canvas');

  const { orientation, drawn } = board;
  const fen = shownFen(board);
  const { pieces: set } = appearance();
  const pieces = diffPieces([], fen);
  const codes = [...new Set(pieces.map(({ code }) => code))];
  const images = new Map(await Promise.all(codes.map(async (code) => [code, await load(pieceUrl(set, code))] as const)));

  const color = colours();
  const font = getComputedStyle(document.querySelector('.cc') ?? document.body).fontFamily;
  const at = (square: string) => {
    const { col, row } = squareToCell(square, orientation);
    return { x: col * CELL, y: row * CELL };
  };
  const fill = (square: string, paint: string) => {
    const { x, y } = at(square);
    pen.fillStyle = paint;
    pen.fillRect(x, y, CELL, CELL);
  };
  const ring = (square: string, paint: string) => {
    const { x, y } = at(square);
    const edge = (inset: number, width: number, ink: string) => {
      const [from, size] = [inset + width / 2, CELL - 2 * inset - width];
      pen.strokeStyle = ink;
      pen.lineWidth = width;
      pen.strokeRect(x + from, y + from, size, size);
    };
    edge(0, CELL * 0.05, paint);
    edge(CELL * 0.05, CELL * 0.02, 'rgb(255 255 255 / 75%)');
  };

  for (const square of SQUARES) fill(square, color(isLightSquare(square) ? '--sq-light' : '--sq-dark'));
  const last = shownMove(board);
  for (const square of last ? [last.from, last.to] : []) fill(square, color(isLightSquare(square) ? '--last-light' : '--last-dark'));
  const over = overlayOf(board, { fen, review: null, label: null, engine: [] });
  for (const square of over.squares) ring(square, color('--look'));
  const check = checkSquare(fen);
  if (check) ring(check, color('--deep-blunder', '#b63039'));

  const write = (square: string) => {
    pen.fillStyle = color(isLightSquare(square) ? '--mark' : '--on-sq-dark');
    // A browser that cannot mix colours on a canvas leaves it as it was.
    if (isLightSquare(square)) pen.fillStyle = `color-mix(in oklab, ${color('--mark')} 85%, #000)`;
  };
  pen.font = `600 ${CELL * 0.15}px ${font}`;
  for (let i = 0; i < 8; i += 1) {
    const file = orientation === 'white' ? FILES[i]! : FILES[7 - i]!;
    const rank = String(orientation === 'white' ? 8 - i : i + 1);
    const left = orientation === 'white' ? 'a' : 'h';
    const foot = orientation === 'white' ? '1' : '8';
    write(left + rank);
    pen.textAlign = 'left';
    pen.textBaseline = 'top';
    pen.fillText(rank, CELL * 0.05, i * CELL + CELL * 0.06);
    write(file + foot);
    pen.textAlign = 'right';
    pen.textBaseline = 'alphabetic';
    pen.fillText(file, (i + 1) * CELL - CELL * 0.05, SIDE - CELL * 0.06);
  }

  for (const { code, square } of pieces) {
    const { x, y } = at(square);
    pen.drawImage(images.get(code)!, x, y, CELL, CELL);
  }

  // The arrows are measured in squares.
  pen.save();
  pen.scale(CELL, CELL);
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  for (const { from, to, tone } of over.arrows) {
    const shape = arrowShape(from, to, orientation);
    if (!shape) continue;
    const paint = color(tone === 'good' ? '--better' : tone === 'bad' ? '--threat' : '--look');
    const [shaft, head] = [new Path2D(shape.shaft), new Path2D(shape.head)];
    pen.strokeStyle = 'rgb(255 255 255 / 85%)';
    pen.lineWidth = 0.17;
    pen.stroke(shaft);
    pen.lineWidth = 0.06;
    pen.stroke(head);
    pen.strokeStyle = paint;
    pen.fillStyle = paint;
    pen.lineWidth = 0.11;
    pen.setLineDash(tone === 'bad' ? [0.16, 0.2] : []);
    pen.stroke(shaft);
    pen.setLineDash([]);
    pen.fill(head);
  }
  const inkOf = ({ tone }: BoardArrow) => color(tone === 'good' ? '--better' : tone === 'bad' ? '--threat' : '--drawn');
  for (const stroke of drawn?.fen === fen ? drawn.strokes : []) {
    const shape = arrowShape(stroke.from, stroke.to, orientation);
    const way = new Path2D(shape ? shape.line + shape.barbs : undefined);
    const { x, y } = at(stroke.from);
    if (!shape) way.arc(x / CELL + 0.5, y / CELL + 0.5, 0.43, 0, 2 * Math.PI);
    pen.strokeStyle = 'rgb(255 255 255 / 80%)';
    pen.lineWidth = 0.16;
    pen.stroke(way);
    pen.strokeStyle = inkOf(stroke);
    pen.lineWidth = 0.1;
    pen.stroke(way);
  }
  pen.restore();

  // A hairline, because a pale sheet and a pale square are nearly one.
  pen.fillStyle = color('--sheet', '#fff');
  pen.fillRect(0, SIDE, SIDE, FOOT);
  pen.fillStyle = color('--line', '#ddd');
  pen.fillRect(0, SIDE, SIDE, CELL * EDGE * 0.5);
  pen.textBaseline = 'middle';
  pen.textAlign = 'left';
  pen.fillStyle = color('--ink');
  pen.font = `600 34px ${font}`;
  pen.fillText(underPicture(board), PAD, SIDE + FOOT / 2);
  pen.textAlign = 'right';
  pen.fillStyle = color('--ink-3');
  pen.font = `500 28px ${font}`;
  pen.fillText('ChessBrain', SIDE - PAD, SIDE + FOOT / 2);

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), 'image/png'));
}
