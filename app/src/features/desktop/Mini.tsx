// A position as a small picture: the mini, whose pieces are marks, and the small board, on which they can be recognised.
import { memo, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { squareToCell } from '@/features/board/geometry';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { useAppearance, type PieceSet } from './appearance';
import { pieceUrl } from './board/pieces';
import { stamp } from './board/stamps';

export interface Placed {
  readonly code: PieceCode;
  /** Columns from the left and rows from the top, as White sees the board. */
  readonly file: number;
  readonly row: number;
}

/** Every piece of a position. What is not a position has none. */
export function piecesOf(fen: string): readonly Placed[] {
  return fen
    .split(' ')[0]!
    .split('/')
    .flatMap((text, row) => {
      let file = 0;
      const placed: Placed[] = [];
      for (const letter of text) {
        if (/[1-8]/.test(letter)) file += Number(letter);
        else if (/[kqrbnp]/i.test(letter)) placed.push({ code: `${letter === letter.toUpperCase() ? 'w' : 'b'}${letter.toUpperCase()}` as PieceCode, file: file++, row });
      }
      return placed;
    })
    .filter((one) => one.file < 8 && one.row < 8);
}

/** The dark squares of any board as one path, each of them this wide. */
const darkSquares = (side: number) =>
  Array.from({ length: 64 }, (_, index) => [index % 8, index >> 3] as const)
    .filter(([x, y]) => (x + y) % 2 === 1)
    .map(([x, y]) => `M${x * side} ${y * side}h${side}v${side}h-${side}z`)
    .join('');
const DARK = darkSquares(1);

/** How much of its square a mark fills: whole pixels at each size, with a pixel free between two marks. */
const MARK = { 16: 1 / 2, 24: 2 / 3, 32: 3 / 4 } as const;

/**
 * The board in miniature, in the wood of the thread around it: a flat tile with a mark for every piece. Four paths, so
 * forty of them cost nothing. A screen reader skips it, because a title is always beside it.
 */
export function Mini({ fen, size = 32, flip = false, grey = false }: {
  readonly fen: string;
  /** 32 in rows, 24 beside words, 16 in tabs. From 40 on there is `SmallBoard`. */
  readonly size?: keyof typeof MARK;
  /** As Black sees it. */
  readonly flip?: boolean;
  /** Nobody has talked about it yet. */
  readonly grey?: boolean;
}) {
  const side = MARK[size];
  const turn = (at: number) => (flip ? 7 - at : at);
  const pieces = piecesOf(fen);
  const marks = (color: 'w' | 'b') =>
    pieces
      .filter((one) => one.code[0] === color)
      .map((one) => `M${turn(one.file)} ${turn(one.row)}h${side}v${side}h-${side}z`)
      .join('');
  return (
    <svg className="mini" data-thread={grey ? 'plain' : undefined} width={size} height={size} viewBox="0 0 8 8" aria-hidden>
      <path className="mini-light" d="M0 0h8v8H0z" />
      <path className="mini-dark" d={DARK} />
      <path className="mini-black" d={marks('b')} />
      <path className="mini-white" d={marks('w')} />
    </svg>
  );
}

/** A square of a small board is this wide in its own measure, so that at 56 pixels each edge of a piece is on a pixel. */
const SQUARE = 7;
const SMALL_DARK = darkSquares(SQUARE);
/**
 * The pieces for squares of 5 to 11 pixels, each from the upper left corner of its square. A drawn piece turns into a grey
 * spot there; of these every part is as wide as a pixel, and what tells one from another is as large as it can be.
 */
const SHAPES: Readonly<Record<string, string>> = {
  P: 'm3.5 2a1.3 1.3 0 0 1 .8 2.3c.25.7.75 1.1 1.15 1.7v1h-3.9v-1c.4-.6.9-1 1.15-1.7a1.3 1.3 0 0 1 .8-2.3z',
  R: 'm1 1h1.2v1h.8v-1h1v1h.8v-1h1.2v2l-.7.6v1.6l.7.8v1h-5v-1l.7-.8v-1.6l-.7-.6z',
  N: 'm2.3.4l1 .7c1.7.1 2.7 1.5 2.7 3.6v2.3h-4c0-1.6 1.2-1.9 1.4-3.1l-1.6.9l-.8-.7l1-2.1z',
  B: 'm3.5.1c.4.35.8.75 1.1 1.2l-1.1 1.3l.5.5l1.1-1.2c.25.45.4.9.4 1.3c0 .7-.4 1.2-1 1.6l1.3 1.2v1h-4.6v-1l1.3-1.2c-.6-.4-1-.9-1-1.6c0-1.1.8-2.2 2-3.1z',
  Q: 'm.3 1.3l1.5 1.7l.3-2.3l1.4 2l1.4-2l.3 2.3l1.5-1.7l-.9 4.2v1.5h-4.6v-1.5z',
  K: 'm3 0h1v.7h.8v.9h-.8v.8c1.3-.7 2.7-.2 2.7 1.1c0 .8-.5 1.4-1.2 1.9v1.6h-4v-1.6c-.7-.5-1.2-1.1-1.2-1.9c0-1.3 1.4-1.8 2.7-1.1v-.8h-.8v-.9h.8z',
};
/** From this side on a piece of the player's own set can be recognised. */
const DRAWN_FROM = 96;
/** The front edge, as on the big board. */
const lipOf = (side: number) => (side < 64 ? 3 : side < DRAWN_FROM ? 4 : Math.round(side / 24));

/**
 * A small board in the wood of the thread around it, with its front edge. `size` is its width, from 40 on, and is taken
 * down to whole pixels for each square. Without one it is as wide as its place, for choosing by eye.
 */
export const SmallBoard = memo(function SmallBoard({ fen, flip = false, last = null, size, stamped = false, grey = false, className = '' }: {
  readonly fen: string;
  readonly flip?: boolean;
  /** The two squares of the last move, "e2e4", which are marked where the pieces are the player's own. */
  readonly last?: string | null;
  readonly size?: number;
  /**
   * It is one of many, so from 96 on its pieces are one picture and not an element each. That is only sharp in its own size:
   * not for a board that begins its way larger than it ends.
   */
  readonly stamped?: boolean;
  /** Nobody has talked about it yet. */
  readonly grey?: boolean;
  readonly className?: string;
}) {
  const { pieces } = useAppearance();
  const turn = (at: number) => (flip ? 7 - at : at);
  const placed = piecesOf(fen);
  const side = size && size - (size % 8);
  const wood = grey ? 'plain' : undefined;
  if (side && side < DRAWN_FROM) {
    const wide = SQUARE * 8;
    const lip = lipOf(side);
    const shapes = (color: 'w' | 'b') =>
      placed
        .filter((one) => one.code[0] === color)
        .map((one) => `M${turn(one.file) * SQUARE} ${turn(one.row) * SQUARE}${SHAPES[one.code[1]!]}`)
        .join('');
    return (
      <svg className={`small-board ${className}`} data-thread={wood} width={side} height={side + lip} viewBox={`0 0 ${wide} ${(wide * (side + lip)) / side}`} aria-hidden>
        <path className="small-light" d={`M0 0h${wide}v${wide}H0z`} />
        <path className="small-dark" d={SMALL_DARK} />
        <path className="small-black" d={shapes('b')} />
        <path className="small-white" d={shapes('w')} />
      </svg>
    );
  }
  const viewBox = `0 0 8 ${side ? (8 * (side + lipOf(side))) / side : 8 + 1 / 3}`;
  const squares = (
    <>
      <path className="small-light" d="M0 0h8v8H0z" />
      <path className="small-dark" d={DARK} />
      {last?.match(/../g)?.map((square) => {
        const { col, row } = squareToCell(square, flip ? 'black' : 'white');
        return <rect key={square} className={(col + row) % 2 === 1 ? 'small-last on-dark' : 'small-last'} x={col} y={row} width="1" height="1" />;
      })}
    </>
  );
  if (side && stamped) {
    return (
      <span className={`small-board wide ${className}`} data-thread={wood} style={{ width: side }} aria-hidden>
        <svg viewBox={viewBox}>{squares}</svg>
        <Stamped fen={fen} flip={flip} side={side} set={pieces} />
      </span>
    );
  }
  return (
    <svg className={`small-board wide ${className}`} data-thread={wood} style={side ? { width: side } : undefined} viewBox={viewBox} aria-hidden>
      {squares}
      {placed.map((one) => (
        <image key={`${one.file}${one.row}`} href={pieceUrl(pieces, one.code)} x={turn(one.file)} y={turn(one.row)} width="1" height="1" />
      ))}
    </svg>
  );
});

const onResize = (tell: () => void) => {
  window.addEventListener('resize', tell);
  return () => window.removeEventListener('resize', tell);
};

/** The pieces as one picture, over the squares. It has a pixel for each of the screen, so it needs to know its size. */
function Stamped({ fen, flip, side, set }: { readonly fen: string; readonly flip: boolean; readonly side: number; readonly set: PieceSet }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Another one when the page is zoomed or goes to another screen.
  const wide = Math.round(side * useSyncExternalStore(onResize, () => window.devicePixelRatio));
  useLayoutEffect(() => {
    const turn = (at: number) => (flip ? 7 - at : at);
    return stamp(canvas.current!, wide, set, piecesOf(fen).map(({ code, file, row }) => ({ code, col: turn(file), row: turn(row) })));
  }, [fen, flip, wide, set]);
  return <canvas ref={canvas} />;
}
