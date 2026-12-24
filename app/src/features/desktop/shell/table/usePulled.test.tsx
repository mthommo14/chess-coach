import { doing, draw, press, type Drawn } from '../../../../../dev/fake-page';

import { usePulled, type Pull } from './usePulled';

const frame = () => doing(() => jest.advanceTimersByTime(20));
let page: Drawn;
let time = 0;

beforeEach(() => {
  jest.useFakeTimers();
  // The page of the tests has a clock of its own for frames, and no way to hold on to a pointer.
  window.requestAnimationFrame = ((step: FrameRequestCallback) => setTimeout(() => step(0), 16)) as unknown as typeof requestAnimationFrame;
  window.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as typeof cancelAnimationFrame;
  Object.assign(globalThis, { requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame });
  HTMLElement.prototype.setPointerCapture = () => undefined;
  time = 0;
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

/** What a pointer does, so many milliseconds after the last thing that it did. The page of the tests knows only a mouse. */
function hand(type: string, x: number, y = 0, after = 10, { pointerId = 1 }: { readonly pointerId?: number } = {}, on: Element = document.body) {
  time += after;
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
  Object.defineProperties(event, { timeStamp: { value: time }, pointerId: { value: pointerId } });
  doing(() => on.dispatchEvent(event));
}

function set(options?: Parameters<typeof usePulled>[1]) {
  const went: (string | [number, number])[] = [];
  const ends: { done: boolean; speed: { x: number; y: number } }[] = [];
  const begin = jest.fn((): Pull => ({
    to: ({ x, y }) => {
      went.push([x, y]);
      return x < 500;
    },
    end: (done, _at, speed) => ends.push({ done, speed }),
  }));
  function Handle() {
    return <header {...usePulled(begin, options)}><button type="button">Away</button></header>;
  }
  page = draw(<Handle />);
  return { went, ends, begin, head: page.box.querySelector('header')! };
}

test('what is pulled hears once a frame how far the pointer is, wherever on the page that is', () => {
  const { went, ends, head } = set();
  hand('pointerdown', 100, 20, 0, {}, head);
  hand('pointermove', 110);
  hand('pointermove', 130);
  expect(went).toEqual([]);
  frame();
  hand('pointermove', 160, 25);
  frame();
  expect(went).toEqual([[30, -20], [60, 5]]);
  hand('pointermove', 180);
  hand('pointerup', 180);
  // The last step does not get lost.
  expect(went.at(-1)).toEqual([80, -20]);
  expect(ends).toEqual([{ done: true, speed: { x: 2, y: -2.5 } }]);
  hand('pointermove', 300);
  frame();
  expect(went).toHaveLength(3);
});

test('a pointer that has rested lets go without any speed', () => {
  const { ends, head } = set();
  hand('pointerdown', 0, 0, 0, {}, head);
  hand('pointermove', 50);
  hand('pointerup', 50, 0, 200);
  expect(ends).toEqual([{ done: true, speed: { x: 0, y: 0 } }]);
});

test('a press that is not quite still stays a press, and so does one on a button', () => {
  const { begin, head } = set({ after: 6, on: (target) => target.closest('button') === null });
  hand('pointerdown', 100, 0, 0, {}, head);
  hand('pointermove', 105);
  hand('pointerup', 105);
  hand('pointerdown', 100, 0, 10, {}, head.querySelector('button')!);
  hand('pointermove', 200);
  hand('pointerup', 200);
  expect(begin).not.toHaveBeenCalled();
});

test('Escape and the browser take it out of the hand, and it can be taken again', () => {
  const { ends, went, head } = set();
  hand('pointerdown', 0, 0, 0, {}, head);
  hand('pointermove', 50);
  expect(press('Escape')).toBe(false);
  hand('pointermove', 90);
  frame();
  expect(went).toEqual([]);
  hand('pointerdown', 0, 0, 10, {}, head);
  hand('pointermove', 50);
  hand('pointercancel', 50);
  expect(ends.map(({ done }) => done)).toEqual([false, false]);
  // Escape has its own meaning again.
  expect(press('Escape')).toBe(true);
});

test('what is pulled can say that it is over, and a second finger does nothing', () => {
  const { ends, went, head } = set();
  hand('pointerdown', 0, 0, 0, {}, head);
  hand('pointermove', 40);
  hand('pointermove', 300, 0, 10, { pointerId: 2 });
  frame();
  expect(went).toEqual([[40, 0]]);
  hand('pointermove', 600);
  frame();
  expect(ends).toHaveLength(1);
});

test('no text is chosen on the way, and none that was chosen before is carried off', () => {
  const { head } = set();
  const kept = (type: string) => doing(() => head.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })));
  expect(kept('selectstart')).toBe(true);
  hand('pointerdown', 0, 0, 0, {}, head);
  expect(kept('selectstart')).toBe(false);
  hand('pointermove', 40);
  expect(kept('dragstart')).toBe(false);
  hand('pointerup', 40);
  expect(kept('dragstart')).toBe(true);
});
