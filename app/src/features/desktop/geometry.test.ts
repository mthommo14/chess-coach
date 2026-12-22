import { deskLayout, NARROW_RAIL, STRIP } from './geometry';

// The table in docs/desktop-ux.md: window, then the board's x, y and side.
test.each([
  [960, 700, { x: 92, y: 98, board: 504, dockX: 608 }],
  [1280, 720, { x: 252, y: 52, board: 616, dockX: 896 }],
  [1440, 900, { x: 276, y: 82, board: 736, dockX: 1032 }],
  [1920, 1080, { x: 372, y: 52, board: 976, dockX: 1440 }],
])('places the board and the dock at %i by %i', (width, height, expected) => {
  const at = deskLayout(width, height);
  expect({ x: at.rail + at.left, y: at.top + STRIP, board: at.board, dockX: at.rail + at.stage }).toEqual(expected);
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

test('a folded rail gives its room to the board', () => {
  const [open, folded] = [deskLayout(1280, 900), deskLayout(1280, 900, 1, true)];
  expect(open.narrow).toBe(false);
  expect(folded).toMatchObject({ narrow: true, rail: NARROW_RAIL });
  expect(folded.board).toBeGreaterThan(open.board);
  expect(deskLayout(1100, 900).narrow).toBe(true);
});
