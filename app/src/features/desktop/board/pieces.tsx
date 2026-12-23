// The pieces as pictures. Classic comes with the app; the other sets are files, fetched when one is chosen.
import { PIECE_SVGS, type PieceCode } from '@/features/board/pieceSvgs';

import { useAppearance, type PieceSet } from '../appearance';

const PIECE_NAMES: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };

export const pieceName = (code: PieceCode) => `${code[0] === 'w' ? 'white' : 'black'} ${PIECE_NAMES[code[1]!]}`;

const CLASSIC = Object.fromEntries(Object.entries(PIECE_SVGS).map(([code, svg]) => [code, `data:image/svg+xml,${encodeURIComponent(svg)}`])) as Record<PieceCode, string>;

export const pieceUrl = (set: PieceSet, code: PieceCode) => (set === 'classic' ? CLASSIC[code] : `/pieces/${set}/${code}.svg`);

export function PieceImage({ code, set }: { readonly code: PieceCode; readonly set?: PieceSet }) {
  const { pieces } = useAppearance();
  return <img src={pieceUrl(set ?? pieces, code)} alt="" draggable={false} />;
}
