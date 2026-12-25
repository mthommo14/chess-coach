import { goodName, worthOf, type Chances } from './worth';

const OPEN = { themes: [] };
const MATE_IN_ONE = { themes: ['mate', 'mateIn1'] };
const MATE_IN_TWO = { themes: ['mate', 'mateIn2'] };

const chances = (before: number, best: number, after: number): Chances => ({ before, best, after });

test('a move within five points of the best one is right', () => {
  expect(worthOf(chances(52, 84, 84), OPEN)).toBe('right');
  expect(worthOf(chances(52, 84, 79), OPEN)).toBe('right');
  expect(worthOf(chances(52, 84, 78), OPEN)).toBe('good');
});

test('a move that keeps what the player had before is good', () => {
  expect(worthOf(chances(52, 84, 71), OPEN)).toBe('good');
  expect(worthOf(chances(52, 84, 52), OPEN)).toBe('good');
  expect(worthOf(chances(52, 84, 47), OPEN)).toBe('good');
  expect(worthOf(chances(52, 84, 46), OPEN)).toBe('bad');
});

test('without a position before it, whatever gives something away is bad', () => {
  expect(worthOf(chances(60, 60, 55), OPEN)).toBe('right');
  expect(worthOf(chances(60, 60, 54), OPEN)).toBe('bad');
});

test('winning by a lot is not as good as a mate that is there', () => {
  expect(worthOf(chances(60, 100, 99), MATE_IN_TWO)).toBe('good');
  expect(worthOf(chances(60, 100, 50), MATE_IN_TWO)).toBe('bad');
});

test('another mate that cannot be stopped is right, unless there was one in one move', () => {
  expect(worthOf(chances(60, 100, 100), MATE_IN_TWO)).toBe('right');
  expect(worthOf(chances(60, 100, 100), MATE_IN_ONE)).toBe('good');
});

test('a move that lets the player be mated is never good, however little there was to lose', () => {
  expect(worthOf(chances(4, 60, 0), OPEN)).toBe('bad');
  expect(worthOf(chances(4, 10, 0), OPEN)).toBe('bad');
});

test('who stood badly has not found a good move by staying there while the best one saves or wins the game', () => {
  expect(worthOf(chances(15, 92, 18), OPEN)).toBe('bad');
  expect(worthOf(chances(8, 10, 4), OPEN)).toBe('bad');
  expect(worthOf(chances(4, 60, 2), OPEN)).toBe('bad');
  expect(worthOf(chances(15, 92, 45), OPEN)).toBe('good');
  expect(worthOf(chances(15, 40, 21), OPEN)).toBe('good');
  expect(worthOf(chances(15, 40, 20), OPEN)).toBe('bad');
});

test('a good move that lost a little is only good enough', () => {
  expect([71, 52, 48].map((after) => goodName({ before: 52, best: 90, after }))).toEqual(['Good move', 'Good move', 'Good enough']);
  // One that was kept without its chances is good all the same.
  expect(goodName(undefined)).toBe('Good move');
});
