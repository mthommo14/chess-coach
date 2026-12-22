import { isAtEnd } from './endFollow';

test('only the end itself re-arms following', () => {
  expect(isAtEnd(0)).toBe(true);
  expect(isAtEnd(3.5)).toBe(true);
  expect(isAtEnd(40)).toBe(false);
});
