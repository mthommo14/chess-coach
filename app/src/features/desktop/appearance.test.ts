import { DEFAULT_APPEARANCE, evaluationFor, linesOver, parseAppearance, wornColor } from './appearance';

const old = (dark: string) => parseAppearance({ version: 2, board: { light: '#EBE7DA', dark }, pieces: 'classic' }).board;

test('nothing stored, or nonsense, gives the defaults', () => {
  expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
  expect(parseAppearance('x')).toEqual(DEFAULT_APPEARANCE);
  expect(
    parseAppearance({ version: 4, theme: 'blue', table: 'glass', board: 'red', pieces: 'marble', evaluation: 7, notation: 'x', pace: 'quick', speaksUp: 'never', lines: 9, arrows: 'yes', sounds: 1 }),
  ).toEqual(DEFAULT_APPEARANCE);
});

test('each good field survives next to a bad one', () => {
  const chosen = { theme: 'dark', table: 'slate', board: 'olive', pieces: 'classic', evaluation: 'words', notation: 'letters', pace: 'slow', speaksUp: false, lines: 3, arrows: true, sounds: false };
  expect(parseAppearance({ version: 4, ...chosen })).toEqual(chosen);
  expect(parseAppearance({ version: 4, ...chosen, pace: 'quick' })).toEqual({ ...chosen, pace: 'normal' });
});

test('the free colours of before become the nearest of the eight', () => {
  // Dark clay, sand, sage, a deep teal, violet, rose, olive and a blue slate, as they could be picked.
  expect(['#AD745E', '#A07E66', '#658F84', '#35677B', '#8E7CA7', '#AE768E', '#919B63', '#506887'].map(old)).toEqual([
    'brick', 'walnut', 'green', 'teal', 'violet', 'plum', 'olive', 'blue',
  ]);
});

test('who never picked a colour gets one for each thread', () => {
  expect([old('#778698'), old('nonsense')]).toEqual(['threads', 'threads']);
  expect(parseAppearance({ version: 2, theme: 'dark', pieces: 'celtic' })).toEqual({ ...DEFAULT_APPEARANCE, theme: 'dark', pieces: 'celtic' });
});

test('the pieces that everybody began with were written down whether or not they were picked, so they do not count', () => {
  expect(parseAppearance({ pieces: 'flat' }).pieces).toBe('chessnut');
  expect(parseAppearance({ version: 2, pieces: 'flat' }).pieces).toBe('flat');
  expect(parseAppearance({ version: 3, board: 'olive', pieces: 'classic' })).toEqual({ ...DEFAULT_APPEARANCE, board: 'olive' });
  expect(parseAppearance({ version: 4, pieces: 'classic' }).pieces).toBe('classic');
});

test('a thread wears its own colour, or the one for all', () => {
  expect(wornColor({ board: 'threads' }, 'plum')).toBe('plum');
  expect(wornColor({ board: 'green' }, 'plum')).toBe('green');
});

test('who is new reads words until they choose', () => {
  expect([evaluationFor({ evaluation: null }, 'new'), evaluationFor({ evaluation: null }, 'club'), evaluationFor({ evaluation: null }, null)]).toEqual(['words', 'numbers', 'numbers']);
  expect(evaluationFor({ evaluation: 'off' }, 'new')).toBe('off');
  // Lines of moves are for who reads numbers, and a single one stands in the strip.
  expect([linesOver({ evaluation: null, lines: 3 }, 'club'), linesOver({ evaluation: null, lines: 3 }, 'new'), linesOver({ evaluation: 'numbers', lines: 1 }, null)]).toEqual([3, 0, 0]);
});
