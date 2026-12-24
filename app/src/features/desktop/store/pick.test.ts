import { keeper } from './pick';

test('a value that says the same is the one from before', () => {
  const same = keeper<{ readonly names: readonly string[] }>();
  const first = same({ names: ['The game'] });
  expect(same({ names: ['The game'] })).toBe(first);
  const second = same({ names: ['The game', 'A try'] });
  expect(second).toEqual({ names: ['The game', 'A try'] });
  expect(same({ names: ['The game'] })).not.toBe(first);
});
