// Sizes of the desktop workspace, from docs/desktop-ux.md. Pure, so the numbers are tested.

/** The desktop screens show from this width; anything narrower keeps the phone and tablet layout. */
export const DESKTOP_MIN_WIDTH = 900;
export const MAX_BOARD = 896;
/** Room kept left of the board on every screen, so it never moves when the evaluation bar shows. */
export const BAR_GUTTER = 32;
export const ABOVE = 56;
export const BELOW = 64;

export interface DeskLayout {
  readonly rail: number;
  readonly pad: number;
  readonly dock: number;
  /** Rail labels are hidden at the narrowest desktop widths. */
  readonly labels: boolean;
  /** Half a screen: tables drop what they can. */
  readonly tight: boolean;
  /** A short window: tighter headers and a lower graph. */
  readonly short: boolean;
  readonly width: number;
  readonly height: number;
  readonly stage: number;
  readonly cell: number;
  readonly board: number;
  /** The board frame's place in the stage; `top` is the top of the row above the board. */
  readonly left: number;
  readonly top: number;
}

export function deskLayout(viewportWidth: number, viewportHeight: number, scale = 1): DeskLayout {
  const [rail, pad, dock] =
    viewportWidth >= 1680 ? [224, 32, 552] : viewportWidth >= 1360 ? [200, 24, 448] : viewportWidth >= 1200 ? [184, 20, 416] : viewportWidth >= 1100 ? [76, 16, 384] : [68, 14, 336];
  const width = Math.min(1600, viewportWidth - rail - 2 * pad);
  const height = Math.max(560, viewportHeight) - 2 * pad;
  const stage = width - dock - pad;
  const room = Math.min(stage - BAR_GUTTER, height - ABOVE - BELOW, MAX_BOARD);
  const cell = Math.max(1, Math.floor((room * Math.min(1, Math.max(0.7, scale))) / 8));
  const board = cell * 8;
  return {
    rail,
    pad,
    dock,
    labels: viewportWidth >= 1200,
    tight: viewportWidth < 1100,
    short: viewportHeight <= 780,
    width,
    height,
    stage,
    cell,
    board,
    left: Math.round(BAR_GUTTER + (stage - BAR_GUTTER - board) / 2),
    top: Math.round((height - board - ABOVE - BELOW) / 2),
  };
}
