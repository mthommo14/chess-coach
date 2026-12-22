import { isListed, keyName } from './commands';

test('a key press is named the way a command writes its key', () => {
  const press = (key: string, held = false) => keyName({ key, ctrlKey: held, metaKey: false });
  expect(press('f')).toBe('F');
  expect(press(' ')).toBe('Space');
  expect(press('ArrowLeft')).toBe('←');
  expect(press('Escape')).toBe('Esc');
  expect(press('k', true)).toBe('Ctrl K');
  expect(keyName({ key: 'k', ctrlKey: false, metaKey: true })).toBe('Ctrl K');
});

test('the search box leaves out the keys that only step', () => {
  const command = (key: string) => ({ name: 'x', icon: 'play', key, run: () => {} }) as const;
  expect(isListed(command('→'))).toBe(false);
  expect(isListed(command('F'))).toBe(true);
});
