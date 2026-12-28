// What becomes of the table when a hand pulls an edge or carries a sheet. Pure: from how things lay when the hand came, and
// how far it has gone.
import { between, clamp, LEAST_BOARD, LIST, listOpen, SCORE, squares, TALK, type Frame, type Moved, type Place, type Plan, type Rect, type SheetName, type SideOf, type Thing } from '../../geometry';

/** Pulled narrower than this share of its least, a sheet is not wanted there, and goes when it is let go. */
const NOT_WANTED = 0.62;
/** So close to the edge of the window a sheet that is let go goes over it. */
const OVER_THE_EDGE = 14;
/** One press of an arrow key on a grip. */
export const STEP = 16;
/** So many pixels at once the width under the hand is looked for, and then closer. All of it is done in every frame of a pull. */
const STRIDES = [16, 4, 1] as const;

const LIMITS = { talk: TALK, score: SCORE, list: LIST } as const;
const SHEETS: readonly SheetName[] = ['talk', 'score', 'list'];
/** The edge of each that a hand can pull. */
export const GRIPS = { talk: 'gripTalk', score: 'gripScore', list: 'gripList' } as const satisfies Record<SheetName, Thing>;

/** The side of the window that a sheet lies on: one that lies under another has the other's side. */
export const sideOf = (name: SheetName, { stacked }: Pick<Plan, 'stacked'>, moved: Moved): SideOf => (name === 'list' ? 'l' : stacked ? moved.talk.side : moved[name].side);

/** Whether the grip of this sheet is pulled up and down: it lies between two sheets. */
export const isFlat = (name: SheetName, { stacked }: Pick<Plan, 'stacked'>): boolean => name === 'score' && stacked;

/** Whether a sheet is as wide as a hand makes it. The scoresheet has the width of what it lies with, over or under the talk and under two boards. */
export const hasWidth = (name: SheetName, { stacked, under }: Pick<Plan, 'stacked' | 'under'>): boolean => name !== 'score' || !(stacked || under);

/** How far the edge of a sheet that a hand can pull is from the side of the window that the sheet lies on. */
const edgeOf = (name: SheetName, side: SideOf, { frame, things }: Plan): number => (side === 'l' ? things[name]!.x + things[name]!.w : frame.width - things[name]!.x);

export interface Pulled {
  readonly moved: Moved;
  /** It was pulled so narrow that it goes. */
  readonly gone: boolean;
  /** How everything lies as long as the hand has it, where the edge goes a little when it is let go: see `rowsNear`. */
  readonly held?: Plan;
  /** Only while the edge stays behind the hand, because its sheet gets no narrower. */
  readonly past?: Past;
}
interface Past {
  /** How everything lies with the sheet as narrow as that. */
  readonly least: Plan;
  /** So many pixels further the hand has gone. */
  readonly by: number;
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
  const side = sideOf(name, plan, moved);
  const way = side === 'l' ? by.x : -by.x;
  const to = (width: number | null): Moved => ({ ...moved, [name]: { ...moved[name], w: width } });
  const lies = SHEETS.filter((one) => isInSight(one, plan));
  const open = (one: SheetName) => ({ ...moved[one], open: lies.includes(one) });
  // A sheet that waits for room goes on waiting while the width is looked for, or it would push the edge as it comes. On a
  // page of the library the two are away for the page.
  const still = plan.things.leaf ? moved : ({ ...moved, talk: open('talk'), score: open('score'), list: open('list') } as Moved);
  const edge = (there: Plan) => edgeOf(name, side, there);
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
  const as = (w: number): Moved => (w === from.w ? moved : to(w));
  const there = draft(as(width));
  const keepsBoard = (w: number) => {
    const next = draft(as(w));
    return next.rest === plan.rest && fits(next, w);
  };
  const near = side === 'l' ? rowsNear(width, there, plan).find(keepsBoard) : undefined;
  const held = near === undefined ? null : heldAt(there, draft(as(near)));
  const least = held ?? there;
  const past = edge(least) > wanted && way < 0 ? { past: { least, by: edge(least) - wanted } } : {};
  const gone = from.w + way < LIMITS[name].least * NOT_WANTED;
  return { moved: gone ? to(null) : as(near ?? width), gone, ...(held && !gone ? { held } : {}), ...past };
}

/**
 * A sheet at the left pushes the board to the right as it gets wider, until that has a row of squares less: its right edge
 * would go there and back all the time. These are the widths next to `width`, the nearest first, with which as much is over at
 * the right of the board as when the hand came, so that this edge is where it was. The sheet has one of them when it is let go.
 */
function rowsNear(width: number, there: Plan, plan: Plan): readonly number[] {
  const row = there.things.beside ? 16 : 8;
  const over = (there.rest ?? 0) - (plan.rest ?? 0);
  if (over === 0) return [];
  const other = over - Math.sign(over) * row;
  return (Math.abs(over) <= row / 2 ? [over, other] : [other, over]).map((by) => width + by);
}

/** What is at the left of the board goes with the hand. The board and everything else lie as in the plan for a width near it. */
function heldAt(hand: Plan, near: Plan): Plan {
  const place = (thing: Thing): Place | null => {
    const [at, there] = [hand.things[thing], near.things[thing]];
    return at && there && at.x + at.w / 2 < hand.things.board!.x ? { ...there, x: at.x, w: at.w } : there;
  };
  return { ...near, things: placed(near, place) };
}

const placed = ({ things }: Plan, place: (thing: Thing) => Place | null) => Object.fromEntries((Object.keys(things) as Thing[]).map((thing) => [thing, place(thing)])) as unknown as Plan['things'];

/**
 * How everything lies while a sheet that is as narrow as it gets is pulled on: it goes over the edge of the window with the
 * hand, and everything else goes as much of its way to where it lies `after` the sheet has gone. Null where another sheet
 * would come or go for that, or the scoresheet would cross the board: none of these can stop half way, so all of it goes at
 * once when the sheet does.
 */
export function pushed(name: SheetName, side: SideOf, { least, by }: Past, after: Plan): Plan | null {
  const others = SHEETS.filter((one) => one !== name);
  if (others.some((one) => isInSight(one, least) !== isInSight(one, after))) return null;
  if (name !== 'score' && isInSight('score', least) && (least.stacked !== after.stacked || least.under !== after.under)) return null;
  const [from, then] = [least.things, after.things];
  // On a page the words beside the board and under it are laid out for another size of it when the hand lets go. Until then
  // it keeps the one it has, and so does the pill, or they would lie on the words.
  const onLeaf = (at: Place | null): Place | null => at && { ...at, x: at.x + then.leaf!.x - from.leaf!.x };
  const to = from.leaf && then.leaf ? { ...then, board: onLeaf(from.board), pill: onLeaf(from.pill) } : then;
  const all = edgeOf(name, side, least);
  const gone = Math.min(all, by);
  const mixed = (a: Rect, b: Rect): Rect => {
    const { x, y, w, h } = between(a, b, gone / all);
    // Each edge is on a whole pixel by itself, or the far one would go back and forth.
    const [left, top] = [Math.round(x), Math.round(y)];
    return { x: left, y: top, w: Math.round(x + w) - left, h: Math.round(y + h) - top };
  };
  // The boards have whole squares on the way too, each across from the hand in its room, so that no edge goes there and back.
  // What is as high as they are stays so.
  const edge = from.board!.h - least.size;
  const size = squares(between(from.board!, to.board!, gone / all).w);
  const place = (thing: Thing): Place | null => {
    const [a, b] = [from[thing], to[thing]];
    if (a && (thing === name || thing === GRIPS[name])) return { ...a, x: a.x + (side === 'l' ? -gone : gone) };
    if (!a || !b || (a.away && b.away)) return a;
    const there = mixed(a, b);
    if (thing === 'board' || thing === 'beside') return { x: side === 'l' ? there.x + there.w - size : there.x, y: there.y, w: size, h: size + edge };
    return a.h === from.board!.h && b.h === to.board!.h ? { ...there, h: size + edge } : there;
  };
  return { ...least, size, things: placed(least, place) };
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
