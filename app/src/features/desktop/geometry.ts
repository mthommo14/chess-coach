// Sizes of the workspace, from docs/desktop-ux.md. Pure, so the numbers are tested. The stylesheet has them as
// custom properties and lays everything out from there.

/** Up to this width the coach shares the space under the board; wider, it has a column of its own. */
export const PHONE_MAX_WIDTH = 900;

export interface Layout {
  readonly phone: boolean;
  /** The columns either side of the board. */
  readonly left: number;
  readonly dock: number;
  /** The board's side, always eight whole squares. */
  readonly board: number;
}

const clamp = (least: number, value: number, most: number) => Math.min(most, Math.max(least, value));
const squares = (room: number) => 8 * Math.floor(Math.max(200, room) / 8);

export function layoutOf(width: number, height: number): Layout {
  if (width <= PHONE_MAX_WIDTH) {
    return { phone: true, left: 0, dock: 0, board: squares(Math.min(width - 38, Math.max(264, height - 484))) };
  }
  const compact = width <= 1200;
  const left = compact ? 260 : clamp(276, 0.22 * width, 364);
  const dock = compact ? 276 : clamp(310, 0.26 * width, 462);
  return { phone: false, left, dock, board: squares(Math.min(height - 176, width - left - dock - 64)) };
}
