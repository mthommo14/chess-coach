import { checkSquare, diffPieces, isPromotionMove, legalDestinations, placementFromFen } from './pieces';
import { cellToSquare, pointToSquare, squareToCell } from './geometry';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('board geometry', () => {
  it('maps squares to cells for both orientations and back', () => {
    expect(squareToCell('a1', 'white')).toEqual({ col: 0, row: 7 });
    expect(squareToCell('a1', 'black')).toEqual({ col: 7, row: 0 });
    expect(cellToSquare(7, 0, 'black')).toBe('a1');
    expect(pointToSquare(10, 10, 320, 'white')).toBe('a8');
    expect(pointToSquare(319, 319, 320, 'black')).toBe('a8');
    expect(pointToSquare(-1, 10, 320, 'white')).toBeNull();
  });
});

describe('diffPieces', () => {
  it('keeps the id of a piece that moves', () => {
    const before = diffPieces([], START);
    const knight = before.find((piece) => piece.square === 'g1')!;
    const after = diffPieces(before, 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1');
    expect(after.find((piece) => piece.square === 'f3')!.id).toBe(knight.id);
    expect(after).toHaveLength(32);
  });

  it('drops a captured piece and moves the capturer', () => {
    const before = diffPieces([], '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1');
    const pawn = before.find((piece) => piece.square === 'e4')!;
    const after = diffPieces(before, '4k3/8/8/3P4/8/8/8/4K3 b - - 0 1');
    expect(after).toHaveLength(3);
    expect(after.find((piece) => piece.square === 'd5')).toEqual({ id: pawn.id, code: 'wP', square: 'd5' });
  });

  it('follows castling rooks and promotions', () => {
    const castle = diffPieces([], 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const rook = castle.find((piece) => piece.square === 'h1')!;
    const castled = diffPieces(castle, 'r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1');
    expect(castled.find((piece) => piece.square === 'f1')!.id).toBe(rook.id);

    const promote = diffPieces([], '1r5k/1P4pp/8/8/8/8/5PPP/2R3K1 w - - 0 1');
    const pawn = promote.find((piece) => piece.square === 'b7')!;
    const promoted = diffPieces(promote, '1Q5k/6pp/8/8/8/8/5PPP/6K1 b - - 0 1');
    expect(promoted.find((piece) => piece.square === 'b8')).toEqual({ id: pawn.id, code: 'wQ', square: 'b8' });
  });
});

describe('chess helpers', () => {
  it('lists legal destinations, promotions and the checked king', () => {
    expect(legalDestinations(START).get('g1')?.sort()).toEqual(['f3', 'h3']);
    expect(isPromotionMove('1r5k/1P4pp/8/8/8/8/5PPP/2R3K1 w - - 0 1', 'b7', 'b8')).toBe(false);
    expect(isPromotionMove('7k/1P4pp/8/8/8/8/5PPP/2R3K1 w - - 0 1', 'b7', 'b8')).toBe(true);
    expect(checkSquare('4r2k/pp4pp/1q5N/3Q4/8/8/PP3PPP/6K1 w - - 1 2')).toBeNull();
    expect(checkSquare('4r1k1/pp4pp/1q5N/3Q4/8/8/PP3PPP/6K1 b - - 0 1')).toBe('g8');
    expect(placementFromFen(START)).toHaveLength(32);
  });
});
