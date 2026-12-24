import { stopAfter } from './ui';

/** What a browser gives: a box whose sides are not its own properties, so that a copy of it is empty. */
class Box {
  constructor(private readonly x: number, private readonly y: number) {}
  get left() {
    return this.x;
  }
  get top() {
    return this.y;
  }
}

const column = [new Box(0, 0), new Box(0, 54), new Box(0, 108)];
const grid = [new Box(0, 0), new Box(200, 0), new Box(0, 250), new Box(200, 250), new Box(0, 500)];

test('up and down go through a column, and stop at its ends', () => {
  expect(stopAfter('ArrowDown', 0, column)).toBe(1);
  expect(stopAfter('ArrowUp', 2, column)).toBe(1);
  expect(stopAfter('ArrowDown', 2, column)).toBe(2);
  expect(stopAfter('ArrowUp', 0, column)).toBe(0);
});

test('in a grid they keep the column, or take the nearest where the last line is short', () => {
  expect(stopAfter('ArrowDown', 1, grid)).toBe(3);
  expect(stopAfter('ArrowDown', 3, grid)).toBe(4);
  expect(stopAfter('ArrowUp', 4, grid)).toBe(2);
  expect(stopAfter('ArrowRight', 1, grid)).toBe(2);
});

test('Home and End go to the ends, and any other key is for somebody else', () => {
  expect(stopAfter('Home', 3, grid)).toBe(0);
  expect(stopAfter('End', 1, grid)).toBe(4);
  expect(stopAfter('Enter', 1, grid)).toBeNull();
});
