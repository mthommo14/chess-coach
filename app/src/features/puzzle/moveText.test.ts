import { formatLine } from './moveText';

describe('move text', () => {
  it('numbers moves the way the explanations do', () => {
    const white = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    expect(formatLine(white, [{ uci: 'h5f7', san: 'Qxf7#' }])).toBe('4.Qxf7#');
    const black = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
    expect(
      formatLine(black, [
        { uci: 'g8f6', san: 'Nf6' },
        { uci: 'h5f7', san: 'Qxf7#' },
      ]),
    ).toBe('3...Nf6 4.Qxf7#');
  });
});
