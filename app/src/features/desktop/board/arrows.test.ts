import { arrowShape } from './arrows';

test('a straight arrow starts beside its piece and ends just before the middle of the last square, from either side', () => {
  expect(arrowShape('e2', 'e4', 'white')).toEqual({
    shaft: 'M4.5 6.06L4.5 4.91',
    head: 'M4.5 4.6L4.67 4.91L4.33 4.91Z',
    tail: { x: 4.5, y: 6.06 },
    line: 'M4.5 6.06L4.5 4.6',
    barbs: 'M4.67 4.91L4.5 4.6L4.33 4.91',
  });
  expect(arrowShape('e2', 'e4', 'black')?.shaft).toBe('M3.5 1.94L3.5 3.09');
});

test('an arrow over one square still shows a line behind its head', () => {
  expect(arrowShape('f2', 'f3', 'white')?.shaft).toBe('M5.5 6.06L5.5 5.91');
});

test('a slanted arrow keeps its distances along its own line', () => {
  const [x, y] = arrowShape('a1', 'h8', 'white')!.line.split('L')[1]!.split(' ').map(Number);
  expect(Math.hypot(7.5 - x!, 0.5 - y!)).toBeCloseTo(0.1, 2);
});

test('a knight arrow turns a corner, along its longer side first', () => {
  expect(arrowShape('g1', 'f3', 'white')?.shaft).toBe('M6.5 7.06L6.5 5.5L5.91 5.5');
});

test('the two arrows of a fork leave by different sides, each with its own corner', () => {
  // Two squares down and one right; two squares left and one up.
  expect(arrowShape('f3', 'g1', 'white')?.shaft).toBe('M5.5 5.94L5.5 7.5L6.09 7.5');
  expect(arrowShape('f3', 'd4', 'white')?.shaft).toBe('M5.06 5.5L3.5 5.5L3.5 4.91');
});

test('all eight knight moves turn a corner, from both sides of the board, and nothing else does', () => {
  for (const side of ['white', 'black'] as const) {
    for (const to of ['c6', 'e6', 'b5', 'f5', 'b3', 'f3', 'c2', 'e2']) expect(arrowShape('d4', to, side)?.line.split('L')).toHaveLength(3);
    for (const to of ['d5', 'd8', 'a4', 'g7', 'a1', 'f7', 'e8']) expect(arrowShape('d4', to, side)?.line.split('L')).toHaveLength(2);
  }
});

test('an arrow to the same square draws nothing', () => {
  expect(arrowShape('e4', 'e4', 'white')).toBeNull();
});
