// Where every board lies one step back from the table: the open thread at the head with its boards large, and the others after
// it in rows on the same columns. Pure. Everything is measured from the upper left corner of what is scrolled.
import { PILL, squares, type Frame, type Hold, type Rect } from '../../geometry';
import type { HungBoard, HungThread } from '../../store/hanging';
import { FIT, fit } from '../match';
import { LIP } from './edge';

interface Sizes {
  /** To the edge of the window, between two boards, and over the first head. */
  readonly margin: number;
  readonly gap: number;
  readonly top: number;
  /** No column is narrower, and there are as many of them as have room. */
  readonly least: number;
}
const ON_TABLE: Sizes = { margin: 40, gap: 24, top: 36, least: 160 };
const IN_HAND: Sizes = { margin: 16, gap: 16, top: 12, least: 128 };
/** On a wide window the rows would be too long to go through. */
const WIDEST = 1640;
/** The boards of the open thread are two columns wide where that leaves the others in sight. */
const LARGE_SHARE = 0.5;
/** Beside those is room for the threads used last. */
const ROWS_BESIDE = 2;
/** A head has two lines, and stands on its boards. `all.css` has the same. */
export const HEAD = 40;
const UNDER_HEAD = 8;
/** Between two rows of threads, and after those of the open one. */
const BETWEEN = 32;
/** Under the last row, so that it can be pulled out from under the pill. */
const FOOT = PILL + 12 + BETWEEN;

/** A board at its place. Under it is its lip. */
export interface Spot {
  readonly id: string;
  readonly thread: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
}
/** A thread: its name, and its boards under that. */
export interface Group {
  readonly id: string;
  readonly head: Rect;
  readonly spots: readonly Spot[];
}
export interface Spread {
  /** In the order of the threads. */
  readonly groups: readonly Group[];
  /** All the boards, in the order in which one goes through them. */
  readonly spots: readonly Spot[];
  readonly height: number;
}

interface Thread {
  readonly id: string;
  readonly boards: readonly { readonly id: string }[];
}

/** The threads that fit what is typed, the best first, and the board that is meant with it. With nothing typed it is all of them. */
export function lookFor(threads: readonly HungThread[], typed: string): { readonly found: readonly HungThread[]; readonly meant: string | null } {
  if (typed.trim() === '') return { found: threads, meant: null };
  const found = threads
    .map((thread) => ({ thread, fits: fit(typed, [thread.title, ...thread.boards.map(({ name }) => name)], thread.about, thread.state, ...thread.boards.map(({ about }) => about)) }))
    .filter(({ fits }) => fits > FIT.none)
    .sort((a, b) => b.fits - a.fits)
    .map(({ thread }) => thread);
  const [first] = found;
  if (!first) return { found, meant: null };
  // The one with that name, where it is a board that is called so and not the thread.
  const named = (board: HungBoard) => fit(typed, [board.name]);
  const best = first.boards.reduce((a, b) => (named(b) > named(a) ? b : a));
  return { found, meant: named(best) > fit(typed, [first.title]) ? best.id : first.active };
}

/** `large` is the open thread, which is the first of them then. While something is looked for all of them are alike. */
export function spreadOf({ frame, hold, threads, large }: { readonly frame: Frame; readonly hold: Hold; readonly threads: readonly Thread[]; readonly large: string | null }): Spread {
  const { margin, gap, top, least } = hold === 'table' ? ON_TABLE : IN_HAND;
  const { safe } = frame;
  const side = Math.max(margin, safe?.left ?? 0, safe?.right ?? 0);
  const room = Math.min(frame.width - 2 * side, WIDEST);
  const cols = Math.max(1, Math.floor((room + gap) / (least + gap)));
  const one = squares((room - (cols - 1) * gap) / cols);
  /** How wide so many columns are. */
  const wide = (count: number) => count * one + (count - 1) * gap;
  const left = Math.round((frame.width - wide(cols)) / 2);

  const groups: Group[] = [];
  /**
   * Lays the boards of a thread from this column on, each of them over so many columns. Its name is as wide as they are, or
   * over so many columns. Gives back where they end.
   */
  const lay = ({ id, boards }: Thread, col: number, y: number, over: number, named?: number): number => {
    const inRow = Math.floor((cols - col) / over);
    const w = wide(over);
    const x = left + col * (one + gap);
    const first = y + HEAD + UNDER_HEAD;
    groups.push({
      id,
      head: { x, y, w: wide(named ?? over * Math.min(inRow, boards.length)), h: HEAD },
      spots: boards.map((board, index) => ({ id: board.id, thread: id, x: x + (index % inRow) * (w + gap), y: first + Math.floor(index / inRow) * (w + LIP + gap), w })),
    });
    return first + Math.ceil(boards.length / inRow) * (w + LIP + gap) - gap;
  };

  let y = top + (safe?.top ?? 0);
  /** The columns before this one are taken by the large boards, for so many rows more. */
  let from = 0;
  let beside = 0;
  let col = 0;
  /** Where the row ends that is being laid, and where everything over the next row does. */
  let end = y;
  let bottom = y;
  for (const thread of threads) {
    const count = thread.boards.length;
    if (thread.id === large) {
      const isLarge = hold === 'table' && count * 2 <= cols && wide(2) <= frame.height * LARGE_SHARE;
      // Where nothing lies beside it the name has the whole row.
      bottom = isLarge ? lay(thread, 0, y, 2) : lay(thread, 0, y, 1, cols);
      from = isLarge ? count * 2 : cols;
      col = from;
      beside = ROWS_BESIDE - 1;
      continue;
    }
    // The boards of a thread stay together, and more than a row has room for begin at its start.
    if (col > 0 && col + count > cols) {
      if (beside > 0 && from + count <= cols) beside -= 1;
      else from = 0;
      y = (from > 0 ? end : bottom) + BETWEEN;
      col = from;
    }
    end = lay(thread, col, y, 1);
    bottom = Math.max(bottom, end);
    col += count;
  }
  return { groups, spots: groups.flatMap(({ spots }) => spots), height: bottom + FOOT };
}

/** The large boards end less than this over the row beside them, and no two rows are as near to each other. */
const ONE_LINE = 120;

/** Where a key leads from one of them: along all of them, or up and down to the next line and what lies straight there. */
export function stepTo(spots: readonly Spot[], id: string, key: string): Spot | null {
  const index = spots.findIndex((spot) => spot.id === id);
  const here = spots[index];
  if (!here) return null;
  if (key !== 'ArrowUp' && key !== 'ArrowDown') {
    const to = { Home: 0, End: spots.length - 1, ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(spots.length - 1, index + 1) }[key];
    return to === undefined ? null : spots[to]!;
  }
  const away = ({ y, w }: Spot) => (key === 'ArrowDown' ? y - here.y - here.w : here.y - y - w);
  const beyond = spots.filter((spot) => away(spot) >= 0);
  const near = Math.min(...beyond.map(away));
  // How much of the way lies beside this one, and then the one that begins where this one does.
  const aside = ({ x, w }: Spot) => Math.max(0, x - here.x - here.w, here.x - x - w) * 100 + Math.abs(x - here.x);
  const line = beyond.filter((spot) => away(spot) < near + ONE_LINE);
  return line.length === 0 ? here : line.reduce((best, spot) => (aside(spot) < aside(best) ? spot : best));
}
