// A picture of the board as it is on show: its colours and pieces, the last move and its badge, the arrows, and a line under
// it that says where the game is. It is drawn from what the board is, so it is the same on a phone where the talk covers the
// board.
import type { AiGame, BoardArrow, GameReview, WrongMoveAnswer } from '@/api/types';
import { isLightSquare, squareToCell } from '@/features/board/geometry';
import { checkSquare, diffPieces } from '@/features/board/pieces';

import { appearance } from '../appearance';
import { arrowShape, crossShape } from '../board/arrows';
import { BADGE, ON_BADGE } from '../board/GradeMark';
import { bestOn, labelOn } from '../board/onShow';
import { overlayOf, type Overlay } from '../board/overlay';
import { pieceUrl } from '../board/pieces';
import { missKey } from '../drive/data';
import { evaluationOf } from '../drive/evaluation';
import { engine } from '../engine/engine';
import { peek, stateOf } from '../resource';
import { shownFen, shownMove } from '../store/line';
import type { Board } from '../store/model';
import { missOf } from '../store/subjects';
import { workspace } from '../store/workspace';
import { underPicture } from './take';

/** Large enough to be read on any screen it is sent to, and a whole number of pixels for each square. */
const CELL = 150;
const SIDE = CELL * 8;
/** The front edge of the board, with the letters on it, and the paper under it. */
const LIP = 36;
const FOOT = 84;
const PAD = 28;
/** A badge as it is on a square 80 wide: how far it hangs over the corner, one of its twenty parts, and the white edge in those. */
const HANGS = CELL * 0.08;
const PART = (CELL * 0.38) / 20;
const RIM = 4 / 3;

const FILES = 'abcdefgh';
const SQUARES = [...FILES].flatMap((file) => [1, 2, 3, 4, 5, 6, 7, 8].map((rank) => `${file}${rank}`));

/** A colour as the page has it now, in its theme and that of the thread. */
function colours() {
  const page = getComputedStyle(document.documentElement);
  const board = document.querySelector('.board-wrap');
  const own = board ? getComputedStyle(board) : page;
  // The words under the board are on paper, whatever the board itself stands on.
  return (name: string) => (/^--(sheet|ink)/.test(name) ? page : own).getPropertyValue(name).trim() || page.getPropertyValue(name).trim();
}

async function load(url: string): Promise<HTMLImageElement> {
  const image = new Image(CELL, CELL);
  image.src = url;
  await image.decode();
  return image;
}

/** What lies over the board on the page, from what has been read for it and what Stockfish has found. */
function overlayNow(board: Board): Overlay {
  const { subject } = board;
  const review = subject.kind === 'game' ? peek<GameReview>(`game:${subject.id}`) : null;
  const ai = subject.kind === 'ai' ? peek<AiGame>(`ai-game:${subject.id}`) : null;
  const { arrows, engine: on, lines } = appearance();
  const best = on && arrows ? bestOn(board, workspace.get().library, evaluationOf(board, engine.get(), review, lines).lines) : [];
  const tried = missOf(board);
  const answer = tried && stateOf<WrongMoveAnswer>(missKey(tried));
  return overlayOf(board, { fen: shownFen(board), review, label: labelOn(board, ai), miss: answer?.data, missComes: answer?.loading, engine: best });
}

/** The board as a PNG. */
export async function pictureOf(board: Board): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE + LIP + FOOT;
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('no canvas');

  const { orientation, drawn } = board;
  const fen = shownFen(board);
  const over = overlayNow(board);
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
  for (const square of over.squares) ring(square, color('--look'));
  const check = checkSquare(fen);
  if (check) ring(check, color('--threat'));

  // The letters stand on the front edge, as on the board. The numbers have no table beside them here, so they are on the squares.
  pen.fillStyle = color('--lip');
  pen.fillRect(0, SIDE, SIDE, LIP);
  pen.font = `600 ${CELL * 0.15}px ${font}`;
  for (let i = 0; i < 8; i += 1) {
    const file = orientation === 'white' ? FILES[i]! : FILES[7 - i]!;
    const rank = String(orientation === 'white' ? 8 - i : i + 1);
    const left = orientation === 'white' ? 'a' : 'h';
    pen.fillStyle = isLightSquare(left + rank) ? color('--mark') : '#000';
    pen.textAlign = 'left';
    pen.textBaseline = 'top';
    pen.fillText(rank, CELL * 0.05, i * CELL + CELL * 0.06);
    pen.fillStyle = color('--on-lip');
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(file, (i + 0.5) * CELL, SIDE + LIP / 2);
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
    const crossed = !shape && stroke.tone === 'bad';
    const way = new Path2D(shape ? shape.line + shape.barbs : crossed ? crossShape(stroke.from, orientation) : undefined);
    const { x, y } = at(stroke.from);
    if (!shape && !crossed) way.arc(x / CELL + 0.5, y / CELL + 0.5, 0.43, 0, 2 * Math.PI);
    pen.strokeStyle = 'rgb(255 255 255 / 80%)';
    pen.lineWidth = 0.16;
    pen.stroke(way);
    pen.strokeStyle = inkOf(stroke);
    pen.lineWidth = 0.1;
    pen.stroke(way);
  }
  pen.restore();

  if (over.grade && last) {
    const badge = BADGE[over.grade];
    const on = ON_BADGE[badge];
    const { x, y } = at(last.to);
    pen.save();
    // On the last file and the last rank it stays within the picture.
    pen.translate(Math.min(x + CELL + HANGS, SIDE - RIM * PART) - 20 * PART, Math.max(y - HANGS, RIM * PART));
    pen.scale(PART, PART);
    for (const [paint, radius] of [['#fff', 10 + RIM], [color(`--deep-${badge}`), 10]] as const) {
      pen.fillStyle = paint;
      pen.beginPath();
      pen.arc(10, 10, radius, 0, 2 * Math.PI);
      pen.fill();
    }
    if ('lines' in on) {
      pen.strokeStyle = '#fff';
      pen.lineWidth = on.width;
      pen.lineCap = 'round';
      pen.lineJoin = 'round';
      pen.stroke(new Path2D(on.lines));
    } else {
      pen.fillStyle = '#fff';
      pen.font = `700 11px ${font}`;
      pen.textAlign = 'center';
      pen.textBaseline = 'alphabetic';
      pen.fillText(on.sign, 10, 14);
    }
    pen.restore();
  }
  const middle = SIDE + LIP + FOOT / 2;
  pen.fillStyle = color('--sheet');
  pen.fillRect(0, SIDE + LIP, SIDE, FOOT);
  pen.textBaseline = 'middle';
  pen.textAlign = 'left';
  pen.fillStyle = color('--ink');
  pen.font = `600 34px ${font}`;
  pen.fillText(underPicture(board), PAD, middle);
  pen.textAlign = 'right';
  pen.fillStyle = color('--ink-3');
  pen.font = `500 28px ${font}`;
  pen.fillText('ChessBrain', SIDE - PAD, middle);

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), 'image/png'));
}
