import { worthOf } from '@/features/puzzle/worth';

import { badWords, goodWords } from './chanceWords';

const WHITE = { orientation: 'white', themes: [] } as const;
const MATE_IN_1 = { orientation: 'white', themes: ['mateIn1'] } as const;
const now = { numbers: true, over: false, later: false } as const;
const over = { ...now, over: true } as const;
const plain = { ...now, numbers: false } as const;

test('a good move says what it keeps and what the bar said the best one is worth, and not what was before', () => {
  expect(goodWords({ before: 52, best: 90, after: 71 }, WHITE, now)).toBe('Good move: you keep 71%. The best one keeps 90%.');
  expect(goodWords({ before: 52, best: 90, after: 71 }, WHITE, over)).toBe('Good move: you kept 71%. The best one would have kept 90%.');
  expect(goodWords({ before: 52, best: 90, after: 48 }, WHITE, now)).toBe('Good enough: you keep 48%. The best one keeps 90%.');
});

test('where the best one is a mate, that is what is said of it', () => {
  expect(goodWords({ before: 23, best: 100, after: 49 }, WHITE, now)).toBe('Good move: you keep 49%. There is a mate.');
  expect(goodWords({ before: 23, best: 100, after: 49 }, WHITE, over)).toBe('Good move: you kept 49%. There was a mate.');
  // It mates as well, and only takes longer.
  expect(goodWords({ before: 90, best: 100, after: 100 }, MATE_IN_1, now)).toBe('Good move: it still leads to mate. There is a mate in one move.');
  expect(goodWords({ before: 90, best: 100, after: 100 }, MATE_IN_1, over)).toBe('Good move: it still led to mate. There was a mate in one move.');
});

test('where a longer look finds the best one no better, nothing better is claimed', () => {
  expect(goodWords({ before: 52, best: 70, after: 71 }, WHITE, now)).toBe("Good move: 71%, up from 52% before Black's last move.");
  expect(goodWords({ before: 52, best: 70, after: 71 }, { ...WHITE, orientation: 'black' }, over)).toBe("Good move: 71%, up from 52% before White's last move.");
  expect(goodWords({ before: 52, best: 70, after: 71 }, WHITE, { ...now, later: true })).toBe('Good move: 71%, up from 52% when the puzzle began.');
  expect(goodWords({ before: 72, best: 70, after: 71 }, WHITE, now)).toBe('Good enough: you keep 71%.');
  expect(goodWords({ before: 52, best: 70, after: 71 }, WHITE, plain)).toBe('Good move.');
  expect(goodWords({ before: 52, best: 100, after: 100 }, WHITE, now)).toBe('Good move: it still leads to mate.');
});

test('somebody who is new to chess is told the same without a number', () => {
  expect(goodWords({ before: 52, best: 90, after: 71 }, WHITE, plain)).toBe('Good move. There is a better one.');
  expect(goodWords({ before: 13, best: 95, after: 48 }, WHITE, plain)).toBe('Good move. There is a much better one.');
  expect(goodWords({ before: 13, best: 95, after: 48 }, WHITE, { ...plain, over: true })).toBe('Good move. There was a much better one.');
  expect(goodWords({ before: 23, best: 100, after: 49 }, WHITE, plain)).toBe('Good move. There is a mate.');
});

test('on a short look a good move is called what it is, without a number or how much better the best one is', () => {
  const rough = { before: 52, best: 90, after: 55, rough: true } as const;
  expect(goodWords(rough, WHITE, now)).toBe('Good move. There is a better one.');
  expect(goodWords(rough, WHITE, over)).toBe('Good move. There was a better one.');
  expect(goodWords({ ...rough, after: 48 }, WHITE, plain)).toBe('Good enough. There is a better one.');
  expect(goodWords({ ...rough, best: 100 }, WHITE, now)).toBe('Good move. There is a mate.');
  // The full look finds that it has lost a little, and it stays what it was called.
  expect(goodWords({ before: 52, best: 84, after: 49, called: 'Good move' }, WHITE, now)).toBe('Good move: you keep 49%. The best one keeps 84%.');
});

test('for everything that counts as good the best one is named, and it is better', () => {
  const percents = Array.from({ length: 101 }, (_, percent) => percent);
  const good = [WHITE, MATE_IN_1].flatMap((puzzle) =>
    percents.flatMap((before) => percents.flatMap((best) => percents.map((after) => ({ puzzle, chances: { before, best, after } })))).filter(({ chances }) => worthOf(chances, puzzle) === 'good'),
  );
  const isTrue = ({ puzzle, chances }: (typeof good)[number]) => {
    const { best, after } = chances;
    const [own, rest] = [`you keep ${after}%.`, best === 100 ? 'There is a mate.' : `The best one keeps ${best}%.`];
    const words = goodWords(chances, puzzle, now);
    return after < best ? words.endsWith(`: ${own} ${rest}`) : best === 100 && words.endsWith('There is a mate in one move.');
  };
  expect(good.length).toBeGreaterThan(10_000);
  expect(good.filter((one) => !isTrue(one))).toEqual([]);
  expect(good.filter(({ puzzle, chances }) => /\d/.test(goodWords(chances, puzzle, plain)))).toEqual([]);
});

test('a bad move says what it did to what stood in the bar', () => {
  expect(badWords({ before: 40, best: 52, after: 24 }, now)).toBe('That takes you from 52% to 24%.');
  expect(badWords({ before: 40, best: 52, after: 24 }, plain)).toBe('That makes your position worse.');
});
