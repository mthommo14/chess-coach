// What becomes of the table when a hand pulls an edge or carries a sheet. Pure: from how things lay when the hand came, and
// how far it has gone.
import { clamp, LIST, listOpen, SCORE, TALK, type Frame, type Moved, type Plan, type SheetName, type SideOf } from '../../geometry';

/** Narrower than this share of its least, a sheet is not wanted there, and goes. */
const NOT_WANTED = 0.62;
/** So close to the edge of the window a sheet that is let go goes over it. */
const OVER_THE_EDGE = 14;
/** One press of an arrow key on a grip. */
export const STEP = 16;

const LIMITS = { talk: TALK, score: SCORE, list: LIST } as const;

/** The side of the window that a sheet lies on: one that lies under another has the other's side. */
export const sideOf = (name: SheetName, { stacked }: Pick<Plan, 'stacked'>, moved: Moved): SideOf => (name === 'list' ? 'l' : stacked ? moved.talk.side : moved[name].side);

/** Whether the grip of this sheet is pulled up and down: it lies between two sheets. */
export const isFlat = (name: SheetName, { stacked }: Pick<Plan, 'stacked'>): boolean => name === 'score' && stacked;

export interface Pulled {
  readonly moved: Moved;
  /** It was pulled so narrow that it goes. */
  readonly gone: boolean;
}

/**
 * An edge is `x` and `y` away from where it was taken, in the plan that was there then. Everything on the table stands in the
 * middle, so a sheet that becomes wider moves as well: its width is the one that brings the edge to the hand.
 */
export function pulled(name: SheetName, by: { readonly x: number; readonly y: number }, plan: Plan, moved: Moved, draft: (moved: Moved) => Plan): Pulled {
  const from = plan.things[name];
  if (!from) return { moved, gone: false };
  if (isFlat(name, plan)) {
    const h = from.h + (moved.first === 'score' ? by.y : -by.y);
    const column = (plan.things.talk?.h ?? 0) + from.h;
    return { moved: { ...moved, score: { ...moved.score, h: Math.round(clamp(h, SCORE.low, Math.max(SCORE.low, column - SCORE.talk))) } }, gone: false };
  }
  const { least, most } = LIMITS[name];
  const left = sideOf(name, plan, moved) === 'l';
  const way = left ? by.x : -by.x;
  const to = (width: number | null): Moved => ({ ...moved, [name]: { ...moved[name], w: width } });
  if (from.w + way < least * NOT_WANTED) return { moved: to(null), gone: true };
  /** How far the edge is into the table. It never comes back while the sheet becomes wider, so its width can be looked for. */
  const edge = ({ things }: Plan) => (left ? things[name]!.x + things[name]!.w : -things[name]!.x);
  const wanted = edge(plan) + way;
  let [low, high] = [least as number, most as number];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (edge(draft(to(middle))) < wanted) low = middle + 1;
    else high = middle;
  }
  return { moved: to(low), gone: false };
}

/** Back to the best size for the window. */
export function untouched(name: SheetName, plan: Plan, moved: Moved): Moved {
  if (isFlat(name, plan)) return { ...moved, score: { ...moved.score, h: null } };
  return { ...moved, [name]: { ...moved[name], w: null } };
}

/**
 * Where a sheet belongs that is held with its middle here. Which side it is on is told from the middle of the board, and
 * which of two is on top from the middle of the window. The talk that comes to where the scoresheet lies sends that across.
 */
export function carried(name: 'talk' | 'score', middle: { readonly x: number; readonly y: number }, board: number, { frame, stacked }: Pick<Plan, 'frame' | 'stacked'>, moved: Moved): Moved {
  const side: SideOf = middle.x < board ? 'l' : 'r';
  const other = name === 'talk' ? 'score' : 'talk';
  const top = middle.y < frame.height / 2 ? name : other;
  const there = { ...moved, [name]: { ...moved[name], side } };
  if (name === 'talk' && side !== moved.talk.side && moved.score.side === side) return { ...there, score: { ...there.score, side: side === 'l' ? 'r' : 'l' } };
  // The order only counts where they lie on one side, by a hand or because there is no room for both beside the board.
  return stacked || there.score.side === there.talk.side ? { ...there, first: top } : there;
}

/** Whether a sheet that is let go here is pushed off the table. */
export const isOverTheEdge = (x: number, { width }: Frame): boolean => x <= OVER_THE_EDGE || x >= width - OVER_THE_EDGE;

/** Whether a sheet lies there: one that is open can be out of sight, where there is no room for it. */
export const isInSight = (name: SheetName, plan: Plan): boolean => {
  const place = plan.things[name];
  return place !== null && !place.away;
};

/** What a key or a button does with a sheet: one that is in sight goes, and any other comes. */
export function toggled(name: SheetName, plan: Plan, moved: Moved): { readonly open: boolean } {
  const open = name === 'list' ? listOpen(moved, plan.frame) : moved[name].open;
  return { open: !(open && isInSight(name, plan)) };
}
