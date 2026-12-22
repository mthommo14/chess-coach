// Sizes of the desktop workspace, from docs/desktop-ux.md. Pure, so the numbers are tested.
// desktop.css changes the type and spacing at the same widths.

/** The desktop screens show from this width; anything narrower keeps the phone and tablet layout. */
export const DESKTOP_MIN_WIDTH = 900;
/** Room kept left of the board on every screen, so it never moves when the evaluation bar shows. */
export const BAR_GUTTER = 24;
/** The rows above and below the board. */
export const STRIP = 52;
/** The rail with its icons alone. */
export const NARROW_RAIL = 56;
/** Below this width the rail has no room for its words. */
export const WIDE_RAIL_FROM = 1180;
/** Below this the page scrolls. */
const MIN_HEIGHT = 560;

export interface DeskLayout {
  readonly rail: number;
  /** The rail shows icons alone: by choice, or for want of room. */
  readonly narrow: boolean;
  readonly dock: number;
  /** The dock's side inset. */
  readonly pad: number;
  readonly height: number;
  readonly stage: number;
  readonly cell: number;
  readonly board: number;
  /** The board's place in the stage; `top` is the top of the row above it. */
  readonly left: number;
  readonly top: number;
}

function sizes(width: number) {
  if (width >= 1660) return { rail: 256, dock: Math.round(Math.min(540, Math.max(460, width * 0.25))), pad: 24, gutter: 28 };
  if (width >= 1360) return { rail: 232, dock: 408, pad: 20, gutter: 20 };
  if (width >= WIDE_RAIL_FROM) return { rail: 200, dock: 384, pad: 16, gutter: 16 };
  return { rail: NARROW_RAIL, dock: 352, pad: 16, gutter: 12 };
}

export function deskLayout(viewportWidth: number, viewportHeight: number, scale = 1, folded = false): DeskLayout {
  const { gutter, dock, pad, ...size } = sizes(viewportWidth);
  const rail = folded ? NARROW_RAIL : size.rail;
  const height = Math.max(MIN_HEIGHT, viewportHeight);
  const stage = viewportWidth - rail - dock;
  const room = Math.min(stage - 2 * gutter - BAR_GUTTER, height - 2 * STRIP);
  const cell = Math.max(1, Math.floor((room * Math.min(1, Math.max(0.7, scale))) / 8));
  const board = cell * 8;
  return {
    rail,
    narrow: rail === NARROW_RAIL,
    dock,
    pad,
    height,
    stage,
    cell,
    board,
    left: Math.round((stage - board - BAR_GUTTER) / 2) + BAR_GUTTER,
    top: Math.round((height - board) / 2) - STRIP,
  };
}
