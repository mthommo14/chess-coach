// The pieces as pictures. Classic comes with the app; the other sets are files, fetched when one is chosen.
import type { SyntheticEvent } from 'react';

import type { PieceCode } from '@/features/board/pieceSvgs';

import { useAppearance, type PieceSet } from '../appearance';
import { CLASSIC } from './pieceArt';

const PIECE_NAMES: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };

export const pieceName = (code: PieceCode) => `${code[0] === 'w' ? 'white' : 'black'} ${PIECE_NAMES[code[1]!]}`;

const DRAWN = Object.fromEntries(Object.entries(CLASSIC).map(([code, svg]) => [code, `data:image/svg+xml,${encodeURIComponent(svg)}`])) as Record<PieceCode, string>;

export const pieceUrl = (set: PieceSet, code: PieceCode) => (set === 'classic' ? DRAWN[code] : `/pieces/${set}/${code}.svg`);

/** A piece whose file does not come is drawn as the app's own: another set is nothing against an empty square. */
const orClassic = (code: PieceCode, name: 'src' | 'href') => ({ currentTarget: image }: SyntheticEvent<Element>) => {
  if (image.getAttribute(name) !== DRAWN[code]) image.setAttribute(name, DRAWN[code]);
};

/**
 * Another piece is another element, in both of these: one whose address changes goes on showing the piece that it was until
 * the file of the new one is there, and a pawn would stand where the position has a queen.
 */
export function PieceImage({ code, set }: { readonly code: PieceCode; readonly set?: PieceSet }) {
  const { pieces } = useAppearance();
  return <img key={code} src={pieceUrl(set ?? pieces, code)} alt="" draggable={false} onError={orClassic(code, 'src')} />;
}

/** The same in a picture of a board, on which a square is one wide. */
export function PieceInPicture({ code, x, y }: { readonly code: PieceCode; readonly x: number; readonly y: number }) {
  const { pieces } = useAppearance();
  // eslint-disable-next-line react/no-unknown-property -- React hears it on a picture in an SVG as well
  return <image key={code} href={pieceUrl(pieces, code)} x={x} y={y} width="1" height="1" onError={orClassic(code, 'href')} />;
}
