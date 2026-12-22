import { DEFAULT_APPEARANCE, parseAppearance } from './appearance';

test('nothing stored, or nonsense, gives the defaults', () => {
  expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
  expect(parseAppearance('x')).toEqual(DEFAULT_APPEARANCE);
  expect(parseAppearance({ preset: 'gone', size: 'big', dots: 1, theme: 'blue', pieces: 'marble' })).toEqual(DEFAULT_APPEARANCE);
});

test('each good field survives next to a bad one', () => {
  const read = parseAppearance({ theme: 'dark', preset: 'clay', size: 83, coordinates: false, dots: 'no', pieces: 'flat', version: 2, folded: true });
  expect(read).toMatchObject({ theme: 'dark', preset: 'clay', size: 85, coordinates: false, dots: true, pieces: 'flat', folded: true });
  expect(read.board).toEqual({ light: '#F9E2CD', dark: '#AD745E' });
});

test('custom colours need both squares', () => {
  expect(parseAppearance({ preset: 'custom', board: { light: '#ffffff', dark: '#336699' } })).toMatchObject({
    preset: 'custom',
    board: { light: '#FFFFFF', dark: '#336699' },
  });
  expect(parseAppearance({ preset: 'custom', board: { light: '#ffffff' } }).preset).toBe('harbour');
});

test('older settings said Flat whether or not it was picked, so they do not count', () => {
  expect(parseAppearance({ pieces: 'flat' }).pieces).toBe('classic');
});
