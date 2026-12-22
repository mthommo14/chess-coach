import { deskLayout } from './geometry';

// The table in docs/desktop-ux.md: window, then the board's x, y and side.
test.each([
  [960, 700, { x: 44, y: 106, board: 544, dockX: 608 }],
  [1280, 720, { x: 222, y: 56, board: 608, dockX: 884 }],
  [1440, 900, { x: 206, y: 66, board: 768, dockX: 996 }],
  [1920, 1080, { x: 304, y: 64, board: 952, dockX: 1344 }],
])('places the board and the dock at %i by %i', (width, height, expected) => {
  const at = deskLayout(width, height);
  expect({ x: at.rail + at.left, y: at.bar + at.top + at.strip, board: at.board, dockX: at.rail + at.stage }).toEqual(expected);
});

test('the board is always eight whole-pixel cells and fits its stage', () => {
  for (let width = 900; width <= 2560; width += 37) {
    for (const height of [480, 600, 768, 1000, 1440]) {
      for (const scale of [0.7, 0.85, 1]) {
        const at = deskLayout(width, height, scale);
        expect(at.board % 8).toBe(0);
        expect(at.left + at.board).toBeLessThanOrEqual(at.stage);
        expect(at.top).toBeGreaterThanOrEqual(0);
      }
    }
  }
});
