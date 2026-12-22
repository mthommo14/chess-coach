import { deskLayout } from './geometry';

// The table in docs/desktop-ux.md: viewport, then the board's x, y and side, and the dock's x and height.
test.each([
  [960, 1000, { x: 115, y: 256, board: 480, dockX: 610, dockHeight: 972 }],
  [1280, 720, { x: 250, y: 76, board: 560, dockX: 844, dockHeight: 680 }],
  [1440, 900, { x: 256, y: 102, board: 688, dockX: 968, dockHeight: 852 }],
  [1920, 1080, { x: 348, y: 88, board: 896, dockX: 1320, dockHeight: 1016 }],
])('places the board and the dock at %i by %i', (width, height, expected) => {
  const at = deskLayout(width, height);
  const origin = at.rail + at.pad + Math.max(0, (width - at.rail - 2 * at.pad - at.width) / 2);
  expect({
    x: origin + at.left,
    y: at.pad + at.top + 56,
    board: at.board,
    dockX: origin + at.stage + at.pad,
    dockHeight: at.height,
  }).toEqual(expected);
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
