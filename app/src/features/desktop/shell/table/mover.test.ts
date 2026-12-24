import { makeMover, type Node } from './mover';

/** An element that writes down what is done to it. A movement stands at `progress` until it is moved on. */
function fake() {
  const went: { readonly from: string; readonly to: string; readonly ms: number; stopped: boolean; progress: number }[] = [];
  const away = new Set<string>();
  const node: Node = {
    style: { width: '', height: '', transform: '' },
    toggleAttribute: (name, on) => {
      if (on) away.add(name);
      else away.delete(name);
      return Boolean(on);
    },
    animate: ((frames: { transform: string }[], { duration }: { duration: number }) => {
      const one = { from: frames[0]!.transform, to: frames[1]!.transform, ms: duration, stopped: false, progress: 0 };
      went.push(one);
      return { cancel: () => (one.stopped = true), effect: { getComputedTiming: () => ({ progress: one.progress }) } };
    }) as unknown as HTMLElement['animate'],
  };
  return { node, went, away, style: node.style };
}

const FRESH = { atOnce: false, fresh: true };
const sheet = (x: number, w = 300) => ({ x, y: 40, w, h: 600 });

test('it has its place at once when it is first there, and goes to the next one from where it is seen', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  mover.lay(sheet(20), FRESH);
  expect(style).toMatchObject({ width: '300px', height: '600px', transform: 'translate(20px, 40px) scale(1)' });
  expect(went).toHaveLength(0);
  mover.lay(sheet(420), FRESH);
  expect(style.transform).toBe('translate(420px, 40px) scale(1)');
  expect(went[0]).toMatchObject({ from: 'translate(20px, 40px) scale(1)', to: 'translate(420px, 40px) scale(1)', ms: 280 });
  // Half of the way there it is sent back.
  went[0]!.progress = 0.5;
  mover.lay(sheet(20), FRESH);
  expect(went[0]!.stopped).toBe(true);
  expect(went[1]!.from).toBe('translate(220px, 40px) scale(1)');
});

test('where nothing has changed nothing is done, and what is asked for at once is there at once', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  mover.lay(sheet(20), FRESH);
  mover.lay(sheet(20), FRESH);
  expect(went).toHaveLength(0);
  mover.lay(sheet(420), FRESH);
  mover.lay(sheet(420), { atOnce: true, fresh: true });
  expect(went).toHaveLength(1);
  expect(went[0]!.stopped).toBe(true);
  expect(style.transform).toBe('translate(420px, 40px) scale(1)');
});

test('an edge that stays where it is does not move, whatever becomes of the other', () => {
  const { node, went } = fake();
  const mover = makeMover(node, false);
  mover.lay(sheet(20, 300), FRESH);
  mover.lay(sheet(20, 400), FRESH);
  // The right edge stays, and the left one is somewhere else.
  mover.lay(sheet(120, 300), FRESH);
  expect(went).toHaveLength(0);
});

test('a board is only drawn larger or smaller by a hand, and drawn anew by React', () => {
  const { node, went, style } = fake();
  const board = (w: number) => ({ x: 100, y: 40, w, h: w + 18 });
  const mover = makeMover(node, true);
  mover.lay(board(800), FRESH);
  expect(style).toMatchObject({ width: '', transform: 'translate(100px, 40px) scale(1)' });
  mover.lay(board(400), { atOnce: true, fresh: false });
  expect(style.transform).toBe('translate(100px, 40px) scale(0.5)');
  // The hand lets go, and React has drawn it for the size that it has by now: it is seen as large as before.
  mover.lay(board(400), FRESH);
  expect(style.transform).toBe('translate(100px, 40px) scale(1)');
  expect(went).toHaveLength(0);
  mover.lay(board(800), FRESH);
  expect(went[0]).toMatchObject({ from: 'translate(100px, 40px) scale(0.5)', to: 'translate(100px, 40px) scale(1)' });
});

test('what goes over the edge says so, and goes faster', () => {
  const { node, went, away } = fake();
  const mover = makeMover(node, false);
  mover.lay(sheet(20), FRESH);
  mover.lay({ ...sheet(-340), away: true }, FRESH);
  expect(away.has('data-away')).toBe(true);
  expect(went[0]!.ms).toBe(220);
  mover.lay(sheet(20), FRESH);
  expect(away.has('data-away')).toBe(false);
});

test('in the hand it stays with the hand, whatever becomes of its place, and is put down from there', () => {
  const { node, went, style } = fake();
  const mover = makeMover(node, false);
  mover.lay(sheet(20), FRESH);
  mover.hold(300, 90);
  expect(style.transform).toBe('translate(300px, 90px) scale(1)');
  mover.lay(sheet(1000, 340), { atOnce: false, fresh: false });
  expect(style).toMatchObject({ width: '340px', transform: 'translate(300px, 90px) scale(1)' });
  expect(went).toHaveLength(0);
  mover.drop(220, 'ease');
  expect(style.transform).toBe('translate(1000px, 40px) scale(1)');
  expect(went[0]).toMatchObject({ from: 'translate(300px, 90px) scale(1)', to: 'translate(1000px, 40px) scale(1)', ms: 220 });
});
