import { whereItStops } from './pasted';

test('a pasted game with a move that cannot be played says where it stops', () => {
  expect(whereItStops('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Bxf9 d5')).toBe('I can read it up to 3...Nf6. 4.Bxf9 is not a move there.');
  expect(whereItStops('[White "Alex"]\n[Black "Sam"]\n\n1. e4 {best} e5 (1... c5 2. Nf3 (2. c3)) 2. Ke3?? *')).toBe('I can read it up to 1...e5. 2.Ke3 is not a move there.');
  expect(whereItStops('[FEN "8/8/4k3/8/8/4K3/4P3/8 w - - 0 1"]\n\n1. Kd4 Kd6 2. e5')).toBe('I can read it up to 1...Kd6. 2.e5 is not a move there.');
});

test('a whole game, and a text that is none, have no such place', () => {
  for (const text of ['1. e4 e5 2. Nf3 1-0', 'What about my last game?', '8/8/4k3/8 w', '']) expect(whereItStops(text)).toBeNull();
});
