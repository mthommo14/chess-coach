// How large the one shape is as a bar, as a menu and as a page, in the measure of the window. Pure.
import { PILL, type Hold, type Plan, type Rect } from '../../geometry';
import type { MenuNow } from './menu';
import { boxOf, type Box } from './shape';

/** The pill is as wide as this where its place is, and wider while it has more to say. `pill.css` has the same. */
export const BAR = 452;
/** Its corners, and those of a page: `tokens.css` has the same. */
const ROUND = PILL / 2;
const LEAF: Readonly<Record<Hold, readonly [top: number, foot: number]>> = { table: [18, 18], phone: [14, 0], side: [0, 0] };

/** How high the menu is. A finger needs higher rows than a pointer. */
const HIGH = { places: { table: 424, hand: 478 }, keys: { table: 536, hand: 536 } } as const;
/** It leaves so much free at the far edge of the window. */
const FREE = 12;

const middle = ({ x, w }: Rect, width: number) => x + (w - width) / 2;

/** The bar in the middle of its place. */
export function barBox({ things: { pill } }: Plan, width = BAR): Box | null {
  if (!pill) return null;
  const w = Math.min(pill.w, width);
  return boxOf({ x: middle(pill, w), y: pill.y, w, h: PILL }, ROUND);
}

/** The menu stands on the foot of the bar and is as wide as that, so that it only grows upwards. */
export function menuBox(plan: Plan, { what, width }: Pick<MenuNow, 'what' | 'width'>): Box | null {
  const { pill } = plan.things;
  if (!pill) return null;
  // The sheet of the keys takes all the room that the pill can have.
  const w = what === 'keys' ? pill.w : Math.min(pill.w, Math.max(width, BAR));
  const h = Math.min(HIGH[what][plan.hold === 'table' ? 'table' : 'hand'], pill.y + PILL - FREE);
  return boxOf({ x: middle(pill, w), y: pill.y + PILL - h, w, h }, ROUND);
}

export function pageBox({ hold, things: { leaf } }: Plan): Box | null {
  return leaf && boxOf(leaf, ...LEAF[hold]);
}
