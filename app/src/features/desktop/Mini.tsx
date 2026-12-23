// A position as a small picture: the mini, which is the mark of a thread, and a small board with real pieces.
import type { PieceCode } from '@/features/board/pieceSvgs';

import { useAppearance } from './appearance';
import { pieceUrl } from './board/pieces';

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

/** The dark squares of any board as one path, in a box of 8. */
const DARK = Array.from({ length: 64 }, (_, index) => [index % 8, index >> 3] as const)
  .filter(([x, y]) => (x + y) % 2 === 1)
  .map(([x, y]) => `M${x} ${y}h1v1h-1z`)
  .join('');

/** How much of its square a mark fills: whole pixels at each size, with a pixel free between two marks. */
const MARK = { 16: 1 / 2, 24: 2 / 3, 32: 3 / 4 } as const;

/**
 * The board in miniature, in the colour of the thread around it: a flat tile with a mark for every piece. Four paths,
 * so forty of them cost nothing. A screen reader skips it, because a title is always beside it.
 */
export function Mini({ fen, size = 32, flip = false, grey = false }: {
  readonly fen: string;
  /** 32 in rows, 24 beside words, 16 in tabs. */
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

/** A small board with the player's own pieces, as wide as its place: for choosing by eye. */
export function SmallBoard({ fen, flip = false }: { readonly fen: string; readonly flip?: boolean }) {
  const { pieces } = useAppearance();
  const turn = (at: number) => (flip ? 7 - at : at);
  return (
    <svg viewBox="0 0 8 8" aria-hidden>
      <path className="thumb-light" d="M0 0h8v8H0z" />
      <path className="thumb-dark" d={DARK} />
      {piecesOf(fen).map((one) => (
        <image key={`${one.file}${one.row}`} href={pieceUrl(pieces, one.code)} x={turn(one.file)} y={turn(one.row)} width="1" height="1" />
      ))}
    </svg>
  );
}
