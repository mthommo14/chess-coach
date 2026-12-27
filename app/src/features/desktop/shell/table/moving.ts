// What becomes of the table when a hand pulls an edge or carries a sheet. Pure: from how things lay when the hand came, and
// how far it has gone.
import { clamp, LEAST_BOARD, LIST, listOpen, SCORE, TALK, type Frame, type Moved, type Plan, type SheetName, type SideOf } from '../../geometry';

/** Narrower than this share of its least, a sheet is not wanted there, and goes. */
const NOT_WANTED = 0.62;
/** So close to the edge of the window a sheet that is let go goes over it. */
const OVER_THE_EDGE = 14;
/** One press of an arrow key on a grip. */
export const STEP = 16;
/** So many pixels at once the width under the hand is looked for, and then closer. All of it is done in every frame of a pull. */
const STRIDES = [16, 4, 1] as const;

const LIMITS = { talk: TALK, score: SCORE, list: LIST } as const;
const SHEETS: readonly SheetName[] = ['talk', 'score', 'list'];

/** The side of the window that a sheet lies on: one that lies under another has the other's side. */
export const sideOf = (name: SheetName, { stacked }: Pick<Plan, 'stacked'>, moved: Moved): SideOf => (name === 'list' ? 'l' : stacked ? moved.talk.side : moved[name].side);

/** Whether the grip of this sheet is pulled up and down: it lies between two sheets. */
export const isFlat = (name: SheetName, { stacked }: Pick<Plan, 'stacked'>): boolean => name === 'score' && stacked;

/** Whether a sheet is as wide as a hand makes it. The scoresheet has the width of what it lies with, over or under the talk and under two boards. */
export const hasWidth = (name: SheetName, { stacked, under }: Pick<Plan, 'stacked' | 'under'>): boolean => name !== 'score' || !(stacked || under);

export interface Pulled {
  readonly moved: Moved;
  /** It was pulled so narrow that it goes. */
  readonly gone: boolean;
}

/**
 * An edge is `x` and `y` away from where it was taken, in the plan that was there then. What is free lies on both sides of
 * the table, so a sheet that becomes wider can move as well: its width is the one that brings the edge to the hand. It stops
 * where a board would have too little, or where another sheet would have no place any more.
 */
export function pulled(name: SheetName, by: { readonly x: number; readonly y: number }, plan: Plan, moved: Moved, draft: (moved: Moved) => Plan): Pulled {
  const from = plan.things[name];
  if (!from) return { moved, gone: false };
  if (isFlat(name, plan)) {
    const h = from.h + (moved.first === 'score' ? by.y : -by.y);
    const column = (plan.things.talk?.h ?? 0) + from.h;
    return { moved: { ...moved, score: { ...moved.score, h: Math.round(clamp(h, SCORE.low, Math.max(SCORE.low, column - SCORE.talk))) } }, gone: false };
  }
  const left = sideOf(name, plan, moved) === 'l';
  const way = left ? by.x : -by.x;
  const to = (width: number | null): Moved => ({ ...moved, [name]: { ...moved[name], w: width } });
  if (from.w + way < LIMITS[name].least * NOT_WANTED) return { moved: to(null), gone: true };
  const lies = SHEETS.filter((one) => isInSight(one, plan));
  const open = (one: SheetName) => ({ ...moved[one], open: lies.includes(one) });
  // A sheet that waits for room goes on waiting while the width is looked for, or it would push the edge as it comes.
  const still = { ...moved, talk: open('talk'), score: open('score'), list: open('list') } as Moved;
  /** How far the edge is into the table. */
  const edge = ({ things }: Plan) => (left ? things[name]!.x + things[name]!.w : -things[name]!.x);
  const wanted = edge(plan) + way;
  const isShort = (there: Plan) => (way < 0 ? edge(there) > wanted : edge(there) < wanted);
  /** Whether the sheet has not had its least or its most before this, each board still has enough, and the other sheets a place. */
  const fits = (there: Plan, width: number) => there.things[name]!.w === width && there.size >= Math.min(LEAST_BOARD, plan.size) && lies.every((one) => isInSight(one, there));
  let width = from.w;
  // From the width that it has, because the edge does not go as far with each pixel, and only where everything still fits.
  // The last pixel is the one that brings the edge to the hand, and no longer stride goes that far.
  for (const stride of STRIDES) {
    for (let there = plan; isShort(there); ) {
      const next = width + (way < 0 ? -stride : stride);
      there = draft({ ...still, [name]: { ...still[name], w: next } });
      if (!fits(there, next) || (stride > 1 && !isShort(there))) break;
      width = next;
    }
  }
  return { moved: width === from.w ? moved : to(width), gone: false };
}

/** Back to the best size for the window. */
export function untouched(name: SheetName, plan: Plan, moved: Moved): Moved {
  if (isFlat(name, plan)) return { ...moved, score: { ...moved.score, h: null } };
  return { ...moved, [name]: { ...moved[name], w: null } };
}

/**
 * Where a sheet belongs that is held with its middle here. Which side it is on is told from the middle of the board, and
 * which of two is on top from the middle of the window. The talk that comes to where the scoresheet lies sends that across.
 * Under two boards the scoresheet has neither, and keeps what it has beside one: nobody would see it change.
 */
export function carried(name: 'talk' | 'score', middle: { readonly x: number; readonly y: number }, board: number, { frame, stacked, under }: Pick<Plan, 'frame' | 'stacked' | 'under'>, moved: Moved): Moved {
  if (under && name === 'score') return moved;
  const side: SideOf = middle.x < board ? 'l' : 'r';
  const other = name === 'talk' ? 'score' : 'talk';
  const top = middle.y < frame.height / 2 ? name : other;
  const there = { ...moved, [name]: { ...moved[name], side } };
  if (name === 'talk' && side !== moved.talk.side && moved.score.side === side) return { ...there, score: { ...there.score, side: side === 'l' ? 'r' : 'l' } };
  // The order only counts where they lie on one side, by a hand or because there is no room for both beside the board.
  return !under && (stacked || there.score.side === there.talk.side) ? { ...there, first: top } : there;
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
