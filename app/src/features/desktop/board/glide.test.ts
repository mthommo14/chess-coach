import { isLeafing, msIn } from './glide';

test('steps that follow one another at once are leafing, and nobody else’s moves are', () => {
  expect(isLeafing('step', 33)).toBe(true);
  expect(isLeafing('step', 400)).toBe(false);
  expect(isLeafing('shown', 33)).toBe(false);
  expect(isLeafing('press', 33)).toBe(false);
});

test('a time reads the same however the stylesheet was made smaller', () => {
  expect(msIn('240ms')).toBe(240);
  expect(msIn(' .24s')).toBe(240);
  expect(msIn('1s')).toBe(1000);
  expect(msIn('0')).toBe(0);
  expect(msIn('')).toBe(0);
});
