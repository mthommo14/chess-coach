import { planOf, type Frame, type Lying } from '../../geometry';
import { BAR, barBox, isLow, menuBox, pageBox } from './measure';

const FRAMES: readonly Frame[] = [
  { width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 1100, height: 800 }, { width: 1024, height: 560 }, { width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }, { width: 820, height: 1180 },
];
const LYING: readonly Lying[] = [{}, { page: 'board' }, { page: 'none' }];
const places = (width: number) => ({ what: 'places' as const, width });

test.each(FRAMES)('on $width by $height the menu grows out of the bar and into the page: each lies inside the next', (frame) => {
  for (const lying of LYING) {
    const plan = planOf(frame, lying);
    const [bar, menu, page] = [barBox(plan)!, menuBox(plan, places(BAR))!, pageBox(plan)];
    expect(menu).toMatchObject({ x: bar.x, w: bar.w, top: bar.top, foot: bar.foot });
    expect(menu.y + menu.h).toBe(bar.y + bar.h);
    expect(menu.y).toBeGreaterThanOrEqual(12);
    expect(menu.y).toBeLessThan(bar.y);
    if (!page) continue;
    expect(page.x).toBeLessThanOrEqual(menu.x);
    expect(page.x + page.w).toBeGreaterThanOrEqual(menu.x + menu.w);
    expect(page.y + page.h).toBeGreaterThanOrEqual(bar.y + bar.h);
  }
});

test('a pill that had more to say stays as wide while the menu is open, so that nothing goes to a side under the hand', () => {
  const plan = planOf({ width: 1440, height: 900 });
  expect(menuBox(plan, places(560))).toMatchObject({ w: 560, x: barBox(plan, 560)!.x });
  // It was never measured, or there is no room for more.
  expect(menuBox(plan, places(0))!.w).toBe(BAR);
  expect(menuBox(plan, places(5000))!.w).toBe(plan.things.pill!.w);
});

test('over the keyboard of a phone there is no room for all of the menu, and it says so', () => {
  const low = (frame: Frame, finding: number | null) => {
    const plan = planOf(frame, { finding });
    return isLow(plan, 'places', menuBox(plan, places(BAR))!);
  };
  for (const frame of FRAMES) expect(low(frame, null)).toBe(false);
  expect(low({ width: 390, height: 844 }, 508)).toBe(false);
  expect(low({ width: 360, height: 740 }, 440)).toBe(true);
  expect(low({ width: 844, height: 390 }, 190)).toBe(true);
});

test('a finger has higher rows, and the sheet of the keys takes the whole place of the pill', () => {
  const [table, phone] = [planOf({ width: 1440, height: 900 }), planOf({ width: 390, height: 844 })];
  expect(menuBox(phone, places(BAR))!.h).toBeGreaterThan(menuBox(table, places(BAR))!.h);
  expect(menuBox(table, { what: 'keys', width: BAR })!.w).toBe(table.things.pill!.w);
});
