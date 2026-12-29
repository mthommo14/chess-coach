import '../../../../../dev/fake-page';

import { planOf, type Frame, type Place } from '../../geometry';
import { makeFoot } from './foot';
import { makeMover } from './mover';

const HEAD = 46;
const PHONES: readonly Frame[] = [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 820, height: 1180 }];
const talkOf = (frame: Frame, up: boolean) => planOf(frame, { up }).things.talk!;

interface Went {
  readonly from: number;
  readonly to: number;
  readonly ms: number;
  readonly ease: string;
  stopped: boolean;
}

const y = (transform: string) => Number(/translate(?:Y\(|\([^,]*, )(-?[\d.]+)px/.exec(transform)?.[1] ?? 0);

/** A sheet as the page has it: its head, the words, and a foot of this height at its lower edge. All that goes anywhere is as far as `done`. */
function page(high: number) {
  const sheet = document.createElement('section');
  sheet.innerHTML = '<header></header><div class="middle"></div><form class="foot"></form>';
  const [middle, foot] = [sheet.querySelector<HTMLElement>('.middle')!, sheet.querySelector<HTMLElement>('.foot')!];
  document.body.append(sheet);
  const now = { high, done: 0 };
  const inSheet = () => parseFloat(sheet.style.height) - now.high;
  Object.defineProperty(middle, 'offsetTop', { get: () => HEAD });
  Object.defineProperty(foot, 'offsetTop', { get: inSheet });
  const goes = new Map<HTMLElement, Went>();
  for (const one of [sheet, foot]) {
    one.animate = ((frames: { transform: string }[], { duration, easing }: { duration: number; easing: string }) => {
      const went: Went = { from: y(frames[0]!.transform), to: y(frames[1]!.transform), ms: duration, ease: easing, stopped: false };
      goes.set(one, went);
      return { cancel: () => (went.stopped = true), effect: { getComputedTiming: () => ({ progress: now.done }) } };
    }) as unknown as HTMLElement['animate'];
  }
  /** Where it is drawn, wherever that is on its way. */
  const at = (one: HTMLElement) => {
    const went = goes.get(one);
    return went && !went.stopped ? went.from + (went.to - went.from) * now.done : y(one.style.transform);
  };
  return {
    now,
    foot,
    goes: (what: 'sheet' | 'foot') => goes.get(what === 'sheet' ? sheet : foot),
    mover: makeMover(sheet, false, false, makeFoot(sheet)),
    /** The upper edge of the foot in the window, and that of the words. */
    top: () => at(sheet) + inSheet() + at(foot),
    underHead: () => at(sheet) + HEAD,
  };
}

/** The sheet as a finger has it, so far up from its low place. */
const pulled = (frame: Frame, share: number): Place => {
  const [low, high] = [talkOf(frame, false), talkOf(frame, true)];
  const top = low.y - (low.y - high.y) * share;
  return { ...high, y: top, sunk: top - high.y };
};

test.each(PHONES)('while a finger has the sheet its foot stays at the foot of the window, and only its head pushes it out: $width x $height', (frame) => {
  for (const [high, up] of [[142, false], [264, true]] as const) {
    const { mover, foot, top, underHead } = page(high);
    mover.lay(talkOf(frame, up), 'now', null);
    expect(foot.style.transform).toBe('');
    for (let share = -0.1; share <= 1.1; share += 0.01) {
      mover.lay(pulled(frame, share), 'now', null);
      expect(top()).toBeCloseTo(Math.max(frame.height - high, underHead()));
    }
    expect(foot.hasAttribute('data-stands')).toBe(true);
    mover.lay(talkOf(frame, up), 'now', null);
    expect([foot.style.transform, foot.hasAttribute('data-stands')]).toEqual(['', false]);
    mover.end();
  }
});

test('let go, it goes from where it was seen to its new height, together with the sheet', () => {
  const [frame] = PHONES as [Frame];
  const { mover, now, top, goes, foot } = page(142);
  mover.lay(talkOf(frame, false), 'now', null);
  mover.lay(pulled(frame, 0.6), 'now', null);
  // Up there it has the text box as well.
  now.high = 264;
  mover.lay(talkOf(frame, true), 'travel', null);
  expect(top()).toBeCloseTo(844 - 142);
  expect(goes('foot')).toMatchObject({ ms: goes('sheet')!.ms, ease: goes('sheet')!.ease });
  now.done = 0.5;
  expect(top()).toBeCloseTo((844 - 142 + 844 - 264) / 2);
  // Sent back on its way it goes on from there.
  const seen = top();
  now.high = 142;
  mover.lay(talkOf(frame, false), 'travel', null);
  now.done = 0;
  expect(top()).toBeCloseTo(seen);
  now.done = 1;
  expect([top(), foot.style.transform]).toEqual([844 - 142, '']);
});

test('put back where it was, it stands still all the way', () => {
  const [frame] = PHONES as [Frame];
  const { mover, now, top } = page(142);
  mover.lay(talkOf(frame, false), 'now', null);
  mover.lay(pulled(frame, 0.6), 'now', null);
  mover.lay(talkOf(frame, false), 'travel', null);
  for (now.done = 0; now.done <= 1; now.done += 0.1) expect(top()).toBeCloseTo(844 - 142);
});

test('the keyboard of a phone takes it along from where it was', () => {
  const [frame] = PHONES as [Frame];
  const { mover, now, top } = page(142);
  mover.lay(talkOf(frame, false), 'now', null);
  now.high = 72;
  mover.lay(planOf(frame, { typing: 508 }).things.talk!, 'travel', null);
  expect(top()).toBeCloseTo(844 - 142);
  now.done = 1;
  expect(top()).toBeCloseTo(508 - 72);
});

test('on a table, and on the way from under a page, it is a part of its sheet like any other', () => {
  const [frame] = PHONES as [Frame];
  const { mover, now, goes, foot } = page(142);
  mover.lay(planOf(frame, { page: 'none' }).things.talk!, 'now', null);
  mover.lay(talkOf(frame, false), 'travel', null);
  expect(goes('sheet')).toBeDefined();
  expect(goes('foot')).toBeUndefined();
  now.high = 264;
  mover.lay(pulled(frame, 0.5), 'now', null);
  mover.lay(planOf({ width: 1440, height: 900 }).things.talk!, 'travel', null);
  expect([goes('foot'), foot.style.transform, foot.hasAttribute('data-stands')]).toEqual([undefined, '', false]);
});
