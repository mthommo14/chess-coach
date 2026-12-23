import { DEFAULT_APPEARANCE, parseAppearance } from './appearance';

test('nothing stored, or nonsense, gives the defaults', () => {
  expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
  expect(parseAppearance('x')).toEqual(DEFAULT_APPEARANCE);
  expect(parseAppearance({ board: 7, theme: 'blue', pieces: 'marble', version: 2 })).toEqual(DEFAULT_APPEARANCE);
});

test('each good field survives next to a bad one', () => {
  expect(parseAppearance({ theme: 'dark', board: { light: '#f8dece', dark: 'red' }, pieces: 'celtic', version: 2 })).toEqual({
    theme: 'dark',
    board: { light: '#F8DECE', dark: '#778698' },
    pieces: 'celtic',
  });
});

test('settings from the first version said Flat whether or not it was picked, so they do not count', () => {
  expect(parseAppearance({ pieces: 'flat' }).pieces).toBe('classic');
});
