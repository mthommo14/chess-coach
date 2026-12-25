import { badWords, betterWords, goodWords } from './chanceWords';

const WHITE = { orientation: 'white' } as const;
const BLACK = { orientation: 'black' } as const;

test('a good move says what the chance is, what it was, and since when', () => {
  expect(goodWords({ before: 52, best: 90, after: 71 }, WHITE, false)).toBe("Good move: 71%, up from 52% before Black's last move.");
  expect(goodWords({ before: 52, best: 90, after: 71 }, BLACK, false)).toBe("Good move: 71%, up from 52% before White's last move.");
  expect(goodWords({ before: 52, best: 90, after: 71 }, WHITE, true)).toBe('Good move: 71%, up from 52% when the puzzle began.');
});

test('one that keeps the chance is not said to be up', () => {
  expect(goodWords({ before: 52, best: 90, after: 52 }, WHITE, false)).toBe("Good move: still 52%, as before Black's last move.");
  expect(goodWords({ before: 52, best: 90, after: 48 }, WHITE, false)).toBe("Good enough: 48%, about as much as the 52% before Black's last move.");
});

test('there is a better one, and a mate in one move by its name', () => {
  expect(betterWords({ before: 52, best: 90, after: 71 }, false)).toBe('There is a better one.');
  expect(betterWords({ before: 52, best: 90, after: 71 }, true)).toBe('There was a better one.');
  expect(betterWords({ before: 13, best: 100, after: 16 }, false)).toBe('There is a much better one.');
  expect(betterWords({ before: 90, best: 100, after: 100 }, false)).toBe('There is a mate in one move.');
});

test('a bad move says what it did to what stood in the bar', () => expect(badWords({ before: 40, best: 52, after: 24 })).toBe('That takes you from 52% to 24%.'));
