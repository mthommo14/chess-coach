import { material } from './material';

test('nothing is taken at the start', () => {
  const at = material('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  expect(at).toEqual({ white: { taken: [], lead: 0 }, black: { taken: [], lead: 0 } });
});

test('taken pieces and the lead follow the position', () => {
  // White has lost the queen; Black has lost the queen, a knight and a pawn.
  const at = material('rnb1kb1r/ppp1pppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1');
  expect(at.black).toEqual({ taken: ['wQ'], lead: 0 });
  expect(at.white).toEqual({ taken: ['bP', 'bN', 'bQ'], lead: 4 });
});

test('a promoted queen never counts as minus one taken', () => {
  const at = material('4k3/8/8/8/8/8/8/QQ2K3 w - - 0 1');
  expect(at.black.taken.filter((code) => code === 'wQ')).toEqual([]);
  expect(at.white.lead).toBe(18);
});

test('a position set up by hand starts with nothing taken', () => {
  const start = '8/P6k/8/8/8/8/7K/q7 w - - 0 1';
  expect(material(start, start).white).toEqual({ taken: [], lead: 0 });
  expect(material('8/P6k/8/8/8/8/7K/8 w - - 0 1', start).white).toEqual({ taken: ['bQ'], lead: 1 });
});
