// Sizes of the desktop workspace, from docs/desktop-ux.md. Pure, so the numbers are tested.
// desktop.css changes the type and spacing at the same widths.

/** The desktop screens show from this width; anything narrower keeps the phone and tablet layout. */
export const DESKTOP_MIN_WIDTH = 900;
/** Room kept left of the board on every screen, so it never moves when the evaluation bar shows. */
export const BAR_GUTTER = 24;
/** Below this the page scrolls. */
const MIN_HEIGHT = 560;

export interface DeskLayout {
  /** The rail's width, or 0 when it runs across the top. */
  readonly rail: number;
  /** The rail's height when it runs across the top, or 0. */
  readonly bar: number;
  readonly dock: number;
  /** The dock's side inset. */
  readonly pad: number;
  /** The row above the board, and the one below it. */
  readonly strip: number;
  /** The workspace: everything but the rail. */
  readonly height: number;
  readonly stage: number;
  readonly cell: number;
  readonly board: number;
  /** The board frame's place in the stage; `top` is the top of the row above the board. */
  readonly left: number;
  readonly top: number;
}

function sizes(width: number) {
  if (width >= 1660) return { rail: 192, bar: 0, dock: Math.round(Math.min(624, Math.max(510, width * 0.3))), pad: 36, gap: 30, strip: 64 };
  if (width >= 1360) return { rail: 160, bar: 0, dock: 444, pad: 24, gap: 20, strip: 60 };
  if (width >= 1180) return { rail: 144, bar: 0, dock: 396, pad: 18, gap: 16, strip: 54 };
  return { rail: 0, bar: 56, dock: 352, pad: 16, gap: 12, strip: 50 };
}

export function deskLayout(viewportWidth: number, viewportHeight: number, scale = 1): DeskLayout {
  const { gap, ...size } = sizes(viewportWidth);
  const { rail, bar, dock, strip } = size;
  const height = Math.max(MIN_HEIGHT, viewportHeight - bar);
  const stage = viewportWidth - rail - dock;
  const room = Math.min(stage - 2 * gap - BAR_GUTTER, height - 2 * strip);
  const cell = Math.max(1, Math.floor((room * Math.min(1, Math.max(0.7, scale))) / 8));
  const board = cell * 8;
  return {
    ...size,
    height,
    stage,
    cell,
    board,
    left: Math.round((stage - board - BAR_GUTTER) / 2) + BAR_GUTTER,
    top: Math.round((height - board) / 2) - strip,
  };
}
