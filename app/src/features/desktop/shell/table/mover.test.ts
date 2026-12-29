import type { Place } from '../../geometry';
import { makeMover, type How, type Mover, type Node } from './mover';

/** An element that writes down what is done to it. A movement stands at `progress` until it is moved on. */
function fake() {
  const went: { readonly from: string; readonly to: string; readonly edges: (string | undefined)[]; readonly ms: number; stopped: boolean; progress: number; currentTime: number }[] = [];
  const away = new Set<string>();
  const node: Node = {
    style: { width: '', height: '', transform: '' },
    toggleAttribute: (name, on) => {
      if (on) away.add(name);
      else away.delete(name);
      return Boolean(on);
    },
    animate: ((frames: { transform: string; top?: string; height?: string }[], { duration }: { duration: number }) => {
      const one = {
        from: frames[0]!.transform,
        to: frames[1]!.transform,
        edges: frames.flatMap(({ top, height }) => [top, height]),
        ms: duration,
        stopped: false,
        progress: 0,
        currentTime: 0,
        cancel: () => (one.stopped = true),
        effect: { getComputedTiming: () => ({ progress: one.progress }) },
      };
      went.push(one);
      return one;
    }) as unknown as HTMLElement['animate'],
  };
  return { node, went, away, style: node.style };
}

const sheet = (x: number, w = 300) => ({ x, y: 40, w, h: 600 });
/** As React lays it on the table, where a board is as wide as it was drawn. */
const lay = (mover: Mover, place: Place, how: How = 'travel') => mover.lay(place, how, place.w);

test('it has its place at once when it is first there, and goes to the next one from where it is seen', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  lay(mover, sheet(20));
  expect(style).toMatchObject({ width: '300px', height: '600px', transform: 'translate(20px, 40px) scale(1)' });
  expect(went).toHaveLength(0);
  lay(mover, sheet(420));
  expect(style.transform).toBe('translate(420px, 40px) scale(1)');
  expect(went[0]).toMatchObject({ from: 'translate(20px, 40px) scale(1)', to: 'translate(420px, 40px) scale(1)', ms: 280 });
  // Half of the way there it is sent back.
  went[0]!.progress = 0.5;
  expect(mover.seen()).toMatchObject({ x: 220 });
  lay(mover, sheet(20));
  expect(went[0]!.stopped).toBe(true);
  expect(went[1]!.from).toBe('translate(220px, 40px) scale(1)');
});

test('a board comes forward from where it hung, and is sent back from wherever it is', () => {
  const { node, went } = fake();
  const mover = makeMover(node, true);
  lay(mover, sheet(200, 800));
  mover.come({ x: 40, y: 6, w: 136, h: 139 }, 320, 'ease');
  expect(went[0]).toMatchObject({ from: 'translate(40px, 6px) scale(0.17)', to: 'translate(200px, 40px) scale(1)', ms: 320 });
  went[0]!.progress = 0.5;
  expect(mover.seen()).toMatchObject({ x: 120, y: 23, w: 468 });
  mover.lay({ x: 60, y: 80, w: 320, h: 328 }, 'travel', null);
  expect(went[1]!.from).toBe('translate(120px, 23px) scale(0.585)');
  expect(went[1]!.to).toBe('translate(60px, 80px) scale(0.4)');
});

test('while the page is at work a movement goes on by the time, although the browser has not told of it yet', () => {
  // As in a browser: a movement that nobody has heard of has no beginning, and one that is asked for a moment says how far it is then.
  class FakeEffect {
    constructor(_: null, __: null, readonly timing: { readonly duration: number }) {}
    at = 0;
    getComputedTiming = () => ({ progress: this.at < this.timing.duration ? this.at / this.timing.duration : null });
  }
  class FakeAnimation {
    constructor(readonly effect: FakeEffect) {}
    set currentTime(at: number) {
      this.effect.at = at;
    }
  }
  Object.assign(globalThis, { Animation: FakeAnimation, KeyframeEffect: FakeEffect });
  const clock = jest.spyOn(performance, 'now').mockReturnValue(1000);
  const { node, went } = fake();
  const mover = makeMover(node, false);
  lay(mover, sheet(20));
  lay(mover, sheet(420));
  Object.assign(went[0]!, { startTime: null });
  clock.mockReturnValue(1070);
  expect(mover.seen()).toMatchObject({ x: 120 });
  clock.mockReturnValue(1300);
  expect(mover.seen()).toMatchObject({ x: 420 });
  // From here on the browser says it.
  Object.assign(went[0]!, { startTime: 1010, progress: 0.5 });
  expect(mover.seen()).toMatchObject({ x: 220 });
  clock.mockRestore();
});

test('what stands in the middle of its place goes by that, however wide the next one is', () => {
  const { node, went } = fake();
  const mover = makeMover(node, false, true);
  lay(mover, sheet(200, 800));
  lay(mover, sheet(40, 500));
  // The middle was at 600, and 350 is that of the new place.
  expect(went[0]).toMatchObject({ from: 'translate(350px, 40px) scale(1)', to: 'translate(40px, 40px) scale(1)' });
});

test('where nothing has changed nothing is done, and what is asked for at once is there at once', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  lay(mover, sheet(20));
  lay(mover, sheet(20));
  expect(went).toHaveLength(0);
  lay(mover, sheet(420));
  lay(mover, sheet(420), 'now');
  expect(went).toHaveLength(1);
  expect(went[0]!.stopped).toBe(true);
  expect(style.transform).toBe('translate(420px, 40px) scale(1)');
});

test('a sheet that lies another way afterwards is there at once, and only its ground goes from the one shape to the other', () => {
  const { node, went, away: marks, style } = fake();
  const mover = makeMover(node, false);
  const [side, under] = [{ x: 24, y: 44, w: 200, h: 780, grows: true as const }, { x: 24, y: 564, w: 1000, h: 260, grows: true as const }];
  lay(mover, side);
  lay(mover, under);
  expect(style).toMatchObject({ width: '1000px', height: '260px', transform: 'translate(24px, 564px) scale(1)' });
  expect([...marks]).toEqual(['data-turned']);
  expect(went[0]).toMatchObject({ from: 'translate(0px, -520px) scale(0.2, 3)', to: 'translate(0px, 0px) scale(1, 1)' });
  // Sent back on the way it goes on from what is seen of it then.
  went[0]!.progress = 0.5;
  expect(mover.seen()).toEqual({ x: 24, y: 304, w: 600, h: 520 });
  lay(mover, side);
  expect(went[0]!.stopped).toBe(true);
  expect(went[1]!.from).toBe('translate(0px, 260px) scale(3, 0.6666666666666666)');
  mover.end();
  expect(marks.size).toBe(0);
});

test('a sheet becomes higher little by little, and its lower edge stays where it is', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  const [low, high] = [{ x: 820, y: 409, w: 340, h: 471, grows: true as const }, { x: 820, y: 44, w: 340, h: 836, grows: true as const }];
  lay(mover, low);
  lay(mover, high);
  expect(style).toMatchObject({ height: '836px', transform: 'translate(820px, 44px) scale(1)' });
  // Its place in the window stays the same meanwhile, and the two numbers make up for each other in each frame.
  expect(went[0]).toMatchObject({ from: style.transform, to: style.transform, edges: ['365px', '471px', '0px', '836px'] });
  went[0]!.progress = 0.5;
  expect(mover.seen()).toEqual({ x: 820, y: 226.5, w: 340, h: 653.5 });
  // Sent back on the way it goes on from what is seen of it then.
  lay(mover, low);
  expect(went[1]).toMatchObject({ from: 'translate(820px, 409px) scale(1)', edges: ['-182.5px', '653.5px', '0px', '471px'] });
});

test('a sheet that leaves the table goes as it lay there, and comes back so', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  const under = { x: 820, y: 409, w: 340, h: 471, grows: true as const };
  lay(mover, under);
  // Alone it would be as high as the window.
  const away = { x: 1220, y: 44, w: 380, h: 836, away: true as const };
  lay(mover, away);
  expect(style).toMatchObject({ width: '340px', height: '471px', transform: 'translate(1220px, 409px) scale(1)' });
  expect(went[0]).toMatchObject({ from: 'translate(820px, 409px) scale(1)', to: style.transform });
  // It is told the same once more.
  lay(mover, away);
  expect(went).toHaveLength(1);
  went[0]!.progress = 1;
  lay(mover, under);
  expect(went[1]).toMatchObject({ from: 'translate(1220px, 409px) scale(1)', to: 'translate(820px, 409px) scale(1)', edges: [undefined, undefined, undefined, undefined] });
  // Over the other edge nothing of it is left in sight.
  lay(mover, { x: -216, y: 78, w: 176, h: 706, away: true });
  expect(style).toMatchObject({ width: '340px', transform: 'translate(-380px, 409px) scale(1)' });
  // In a window of another size it has the size that belongs there.
  lay(mover, { x: -240, y: 78, w: 200, h: 640, away: true }, 'now');
  expect(style).toMatchObject({ width: '200px', height: '640px', transform: 'translate(-240px, 78px) scale(1)' });
});

test('while a hand moves its place it goes along, and what is left of an earlier way goes on', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  lay(mover, sheet(20));
  mover.lay(sheet(30), 'along', null);
  expect(style.transform).toBe('translate(30px, 40px) scale(1)');
  expect(went).toHaveLength(0);
  mover.lay(sheet(430), 'travel', null);
  went[0]!.currentTime = 90;
  mover.lay(sheet(440), 'along', null);
  // As far from its place as before, and at the same moment of its way.
  expect(went).toHaveLength(2);
  expect(went[1]).toMatchObject({ from: 'translate(40px, 40px) scale(1)', to: 'translate(440px, 40px) scale(1)', ms: 280, currentTime: 90 });
});

test('an edge that stays where it is does not move, whatever becomes of the other', () => {
  const { node, went } = fake();
  const mover = makeMover(node, false);
  lay(mover, sheet(20, 300));
  lay(mover, sheet(20, 400));
  // The right edge stays, and the left one is somewhere else.
  lay(mover, sheet(120, 300));
  expect(went).toHaveLength(0);
});

test('a board is only drawn larger or smaller by a hand, and drawn anew by React', () => {
  const { node, went, style } = fake();
  const board = (w: number) => ({ x: 100, y: 40, w, h: w + 18 });
  const mover = makeMover(node, true);
  lay(mover, board(800));
  expect(style).toMatchObject({ width: '', transform: 'translate(100px, 40px) scale(1)' });
  mover.lay(board(400), 'along', null);
  expect(style.transform).toBe('translate(100px, 40px) scale(0.5)');
  // The hand lets go, and React has drawn it for the size that it has by now: it is seen as large as before.
  lay(mover, board(400));
  expect(style.transform).toBe('translate(100px, 40px) scale(1)');
  expect(went).toHaveLength(0);
  lay(mover, board(800));
  expect(went[0]).toMatchObject({ from: 'translate(100px, 40px) scale(0.5)', to: 'translate(100px, 40px) scale(1)' });
});

test('a board that is drawn for another size on its way is seen as large as before, and is as large as its place in the end', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, true);
  lay(mover, { x: 66, y: 70, w: 536, h: 554 });
  // One step back from a page: drawn as on the table, and seen among all the boards.
  mover.lay({ x: 40, y: 84, w: 360, h: 378 }, 'travel', 760);
  expect(went[0]).toMatchObject({ from: `translate(66px, 70px) scale(${(536 / 360) * (360 / 760)})`, to: `translate(40px, 84px) scale(${360 / 760})` });
  expect(style.transform).toBe(`translate(40px, 84px) scale(${360 / 760})`);
  // Drawn once more for the same size, it goes on.
  mover.lay({ x: 40, y: 84, w: 360, h: 378 }, 'travel', 760);
  expect(went).toHaveLength(1);
});

test('what goes over the edge says so, and goes faster', () => {
  const { node, went, away } = fake();
  const mover = makeMover(node, false);
  lay(mover, sheet(20));
  lay(mover, { ...sheet(-340), away: true });
  expect(away.has('data-away')).toBe(true);
  expect(went[0]!.ms).toBe(220);
  lay(mover, sheet(20));
  expect(away.has('data-away')).toBe(false);
});

test('in the hand it stays with the hand, whatever becomes of its place, and is put down from there', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  lay(mover, sheet(20));
  mover.hold(300, 90);
  expect(style.transform).toBe('translate(300px, 90px) scale(1)');
  mover.lay(sheet(1000, 340), 'travel', null);
  expect(style).toMatchObject({ width: '340px', transform: 'translate(300px, 90px) scale(1)' });
  expect(went).toHaveLength(0);
  mover.drop(220, 'ease');
  expect(style.transform).toBe('translate(1000px, 40px) scale(1)');
  expect(went[0]).toMatchObject({ from: 'translate(300px, 90px) scale(1)', to: 'translate(1000px, 40px) scale(1)', ms: 220 });
});
