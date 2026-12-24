import { START_FEN } from '../../store/model';
import { whyNot } from './refused';

test.each([
  ['in check', '4k3/8/8/8/8/8/4r3/R3K3 w - - 0 1', 'a1', 'a2', 'You are in check, and that does not help.'],
  ['pinned', '4k3/4r3/8/8/8/8/4N3/4K3 w - - 0 1', 'e2', 'c3', 'That would leave your king in check.'],
  ['a pinned pawn', '4k3/8/8/7b/8/8/4P3/3K4 w - - 0 1', 'e2', 'e3', 'That would leave your king in check.'],
  ['a king beside a rook', '4k3/3r4/8/8/8/8/8/4K3 w - - 0 1', 'e1', 'd1', 'Your king would be in check there.'],
  ['not how it goes', START_FEN, 'g1', 'g3', 'The knight cannot go to g3.'],
  ['onto a piece of its own', START_FEN, 'a1', 'a2', 'The rook cannot go to a2.'],
  ['a pawn through a piece', 'rnbqkbnr/pppppppp/8/8/8/4N3/PPPPPPPP/RNBQKB1R w KQkq - 0 1', 'e2', 'e4', 'The pawn cannot go to e4.'],
])('%s', (_, fen, from, to, says) => expect(whyNot(fen, from, to)).toBe(says));
