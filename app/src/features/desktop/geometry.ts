// The sizes of the three places, from docs/desktop-ux.md. Pure, so the numbers are tested. The board is worked out
// first, always as eight whole squares, and the sheet takes what is left.

/** Up to this width the sheet is under the board. */
export const PHONE_MAX_WIDTH = 900;
/** Up to this width the threads are a rail of small boards. */
const RAIL_MAX_WIDTH = 1279;
/** From this width the sheet grows beyond its best width. */
const ROOMY_WIDTH = 1600;
/** Up to this height the rows around the board are lower. */
const LOW_MAX_HEIGHT = 779;
/** Up to this height a phone lies on its side. */
const SIDEWAYS_MAX_HEIGHT = 480;
/** Up to this height a phone leaves out the strip and the line of moves. */
const SMALL_MAX_HEIGHT = 640;

/** The least a board has on a phone, and what it has from a height on where the talk keeps its three lines beside that. */
const LEAST_BOARD = 264;
const EASY_BOARD = 280;
const EASY_HEIGHT = 660;

/** Up to this height the first visit has a smaller board, so that all four answers are seen. `first.css` has the same. */
const FIRST_MAX_HEIGHT = 720;

/** One of Stockfish's lines over the strip. */
const LINE = 20;

/** The sheet's column at its best, and at its least beside the rail. */
const TALK = 440;
const TALK_LEAST = 360;
/** The sheet's own margin at the right. */
const MARGIN = 8;
/** A sheet this wide has the moves in a column of their own. */
const TWO_COLUMNS = 688;

export interface Layout {
  /** `side` is a phone on its side: the board at the left, the sheet at the right. */
  readonly kind: 'wide' | 'rail' | 'phone' | 'side';
  /** The width of the threads; 0 where they are in a drawer. */
  readonly side: number;
  /** The side of the board, always a multiple of 8. */
  readonly board: number;
  /** The width of the sheet itself. */
  readonly sheet: number;
  /** The sheet has room for the moves beside the talk. */
  readonly two: boolean;
  /** The rows around the board are lower. */
  readonly low: boolean;
  /** The height kept free for Stockfish's lines, so that the board does not move when they come. */
  readonly lines: number;
}

export interface Moment {
  /** What a phone's keyboard leaves to see; null while there is none. */
  readonly typing?: number | null;
  /** The first visit, which has no threads. */
  readonly first?: boolean;
  /** How many of Stockfish's lines stand over the strip. */
  readonly over?: number;
}

const squares = (room: number) => 8 * Math.floor(Math.max(160, room) / 8);

export function layoutOf(width: number, height: number, { typing = null, first = false, over = 0 }: Moment = {}): Layout {
  const lines = over * LINE;
  if (width <= PHONE_MAX_WIDTH) {
    const phone = { side: 0, sheet: width, two: false, lines } as const;
    if (typing !== null) return { ...phone, kind: 'phone', board: squares(Math.min(width - 6, typing - 176)), low: true, lines: 0 };
    if (height <= SIDEWAYS_MAX_HEIGHT && width > height) {
      const board = squares(height - 12);
      return { ...phone, kind: 'side', board, sheet: width - board - 20 - MARGIN, low: true };
    }
    const low = height <= SMALL_MAX_HEIGHT;
    // The talk gives up some of its room for that, because it can be pulled up over the board.
    const least = height >= EASY_HEIGHT && lines === 0 ? EASY_BOARD : LEAST_BOARD;
    return { ...phone, kind: 'phone', board: first && height <= FIRST_MAX_HEIGHT ? 224 : squares(Math.min(width - 6, Math.max(height - 416 - lines, least))), low };
  }
  const low = height <= LOW_MAX_HEIGHT;
  const around = (low ? 184 : 228) + lines;
  if (width <= RAIL_MAX_WIDTH) {
    const side = 64;
    const air = 48;
    const board = squares(Math.min(height - around, width - side - TALK_LEAST - air));
    const talk = Math.min(TALK, Math.max(TALK_LEAST, width - side - air - board));
    return { kind: 'rail', side, board, sheet: talk - MARGIN, two: false, low, lines };
  }
  const roomy = width >= ROOMY_WIDTH;
  const side = low ? 240 : roomy ? 272 : 256;
  const air = 64;
  const board = squares(Math.min(height - around, width - side - TALK - air));
  const sheet = (roomy ? width - side - board - air : TALK) - MARGIN;
  return { kind: 'wide', side, board, sheet, two: sheet >= TWO_COLUMNS, low, lines };
}
