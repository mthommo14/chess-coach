import { formatLine, gameHeading, gameLink } from './moveText';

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

describe('the game a puzzle came from', () => {
  it('names the opponent with their rating, and without brackets when a pasted game does not say it', () => {
    expect(gameHeading({ opponent: 'example_friend', opponent_rating: 1150 })).toBe('Your game vs example_friend (1150)');
    expect(gameHeading({ opponent: 'Sam', opponent_rating: null })).toBe('Your game vs Sam');
  });

  it('links to where the game was played, and has no link for a pasted game without an address', () => {
    expect(gameLink({ url: 'https://www.chess.com/game/live/143211223344' })).toEqual({ url: 'https://www.chess.com/game/live/143211223344', label: 'Open the game on chess.com' });
    expect(gameLink({ url: 'https://lichess.org/abcdefgh' })).toEqual({ url: 'https://lichess.org/abcdefgh', label: 'Open the game on lichess.org' });
    expect(gameLink({ url: null })).toBeNull();
  });
});
