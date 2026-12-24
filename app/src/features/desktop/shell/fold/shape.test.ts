import { boxBetween, boxOf, cutTo, makeShape, type Part } from './shape';

/** An element that writes down what is done to it. A movement stands at `progress` until it is moved on. */
function fake() {
  const went: { readonly frames: Record<string, string>[]; readonly ms: number; stopped: boolean; progress: number; onfinish?: () => void }[] = [];
  const part: Part = {
    style: { width: '', height: '', transform: '', borderRadius: '', clipPath: '' },
    animate: ((frames: Record<string, string>[], { duration }: { duration: number }) => {
      const one = { frames, ms: duration, stopped: false, progress: 0, cancel: () => (one.stopped = true), effect: { getComputedTiming: () => ({ progress: one.progress }) } };
      went.push(one);
      return one;
    }) as unknown as HTMLElement['animate'],
  };
  return { part, went };
}

const WINDOW = { x: 0, y: 0, w: 1000, h: 800 };
const bar = boxOf({ x: 300, y: 736, w: 400, h: 52 }, 26);
const menu = boxOf({ x: 300, y: 368, w: 400, h: 420 }, 26);
const pace = { ms: 200, ease: 'linear' };

test('what is cut away is counted from the edges of where the words lie', () => {
  expect(cutTo(bar, WINDOW)).toBe('inset(736px 300px 12px 300px round 26px 26px 26px 26px)');
  // A page lies in a place of its own, and has other corners above than below.
  expect(cutTo(boxOf({ x: 20, y: 44, w: 960, h: 744 }, 18, 0), { x: 20, y: 44, w: 960, h: 744 })).toBe('inset(0px 0px 0px 0px round 18px 18px 0px 0px)');
});

test('it is there at once when it is first laid, and the ground has the same size and corners', () => {
  const [words, under] = [fake(), fake()];
  makeShape(words.part, () => under.part).lay(bar, WINDOW, pace);
  expect(words.went).toHaveLength(0);
  expect(words.part.style.clipPath).toBe(cutTo(bar, WINDOW));
  expect(under.part.style).toMatchObject({ transform: 'translate(300px, 736px)', width: '400px', height: '52px', borderRadius: '26px 26px 26px 26px' });
});

test('it can be turned round at any moment, and goes back from where it is seen', () => {
  const [words, under] = [fake(), fake()];
  let arrived = 0;
  const shape = makeShape(words.part, () => under.part, () => (arrived += 1));
  shape.lay(bar, WINDOW);
  expect(arrived).toBe(1);
  shape.lay(menu, WINDOW, pace);
  words.went[0]!.progress = 0.25;
  expect(shape.seen()).toMatchObject({ y: 736 - 92, h: 52 + 92 });
  shape.lay(bar, WINDOW, pace);
  // Both parts go together, from the same place.
  expect([words.went[0]!.stopped, under.went[0]!.stopped]).toEqual([true, true]);
  expect(words.went[1]!.frames[0]).toEqual({ clipPath: cutTo(boxBetween(bar, menu, 0.25), WINDOW) });
  expect(under.went[1]!.frames[0]).toMatchObject({ height: '144px' });
  // The one that was turned round never arrives.
  words.went[0]!.onfinish?.();
  expect(arrived).toBe(1);
  words.went[1]!.onfinish?.();
  expect(arrived).toBe(2);
  expect(shape.isGoing()).toBe(false);
});

test('a curve that goes past its end never gives a corner less than nothing', () => {
  expect(boxBetween(boxOf(bar, 26), boxOf(menu, 0), 1.05)).toMatchObject({ top: 0, foot: 0 });
});

test('it can begin from where another shape is seen', () => {
  const { part, went } = fake();
  const page = { x: 20, y: 44, w: 960, h: 744 };
  const shape = makeShape(part, () => null);
  shape.from(menu);
  shape.lay(boxOf(page, 18), page, pace);
  expect(went[0]!.frames[0]).toEqual({ clipPath: cutTo(menu, page) });
});

test('sent once more to where it goes already, it goes on as it was, and at once it is there', () => {
  const { part, went } = fake();
  const shape = makeShape(part, () => null);
  shape.lay(bar, WINDOW);
  shape.lay(menu, WINDOW, pace);
  shape.lay({ ...menu }, WINDOW, pace);
  expect(went).toHaveLength(1);
  shape.lay(menu, WINDOW);
  expect([went[0]!.stopped, shape.isGoing()]).toEqual([true, false]);
});
