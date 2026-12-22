import { arrowShape } from './arrows';

test('a straight arrow points at the middle of its square, from either side of the board', () => {
  expect(arrowShape('e2', 'e4', 'white')).toEqual({ shaft: 'M4.5 6.2L4.5 4.98', head: 'M4.5 4.62L4.77 5.04L4.23 5.04Z' });
  expect(arrowShape('e2', 'e4', 'black')).toEqual({ shaft: 'M3.5 1.8L3.5 3.02', head: 'M3.5 3.38L3.23 2.96L3.77 2.96Z' });
});

test('an arrow over one square still shows a line behind its head', () => {
  expect(arrowShape('f2', 'f3', 'white')?.shaft).toBe('M5.5 6.4L5.5 5.92');
});

test('a knight arrow turns a corner, along its longer side first', () => {
  expect(arrowShape('g1', 'f3', 'white')?.shaft).toBe('M6.5 7.05L6.5 5.5L5.98 5.5');
});

test('an arrow to the same square draws nothing', () => {
  expect(arrowShape('e4', 'e4', 'white')).toBeNull();
});
