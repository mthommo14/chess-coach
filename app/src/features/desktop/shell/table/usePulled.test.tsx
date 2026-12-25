import { doing, draw, press, type Drawn } from '../../../../../dev/fake-page';
import { frame, hand, newHand } from '../../../../../dev/fake-hand';

import { usePulled, type Pull } from './usePulled';

let page: Drawn;

beforeEach(newHand);
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

function set(options?: Parameters<typeof usePulled>[1]) {
  const clicks: string[] = [];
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
    return <><header {...usePulled(begin, options)} onClick={() => clicks.push('head')}><button type="button">Away</button></header><footer onClick={() => clicks.push('foot')} /></>;
  }
  page = draw(<Handle />);
  return { went, ends, begin, clicks, head: page.box.querySelector('header')!, foot: page.box.querySelector('footer')! };
}
/** The browser takes the end of every press for a click, on what has the pointer. */
const letGo = (x: number, on: HTMLElement) => {
  hand('pointerup', x);
  doing(() => on.click());
};
const pressOn = (on: HTMLElement) => {
  hand('pointerdown', 0, 0, 10, {}, on);
  letGo(0, on);
};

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

test('the end of a pull is no press, and the next one is, with the pointer or with a key', () => {
  const { clicks, head } = set();
  hand('pointerdown', 0, 0, 0, {}, head);
  hand('pointermove', 50);
  letGo(50, head);
  expect(clicks).toEqual([]);
  pressOn(head);
  expect(clicks).toEqual(['head']);
  hand('pointerdown', 0, 0, 10, {}, head);
  hand('pointermove', 50);
  hand('pointerup', 50);
  // Enter on a button is a click of its own.
  press('Enter', {}, head);
  doing(() => head.click());
  expect(clicks).toEqual(['head', 'head']);
});

test('what was let go after Escape is no press either, however long that took, and nothing is chosen until then', () => {
  const { clicks, ends, head, foot } = set();
  const kept = (type: string) => doing(() => head.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })));
  hand('pointerdown', 0, 0, 0, {}, head);
  hand('pointermove', 50);
  press('Escape');
  press('Escape', { repeat: true });
  doing(() => jest.advanceTimersByTime(3000));
  hand('pointermove', 90);
  expect([kept('selectstart'), kept('dragstart')]).toEqual([false, false]);
  // A second finger has nothing to do with it.
  hand('pointerdown', 0, 0, 10, { pointerId: 2 }, foot);
  hand('pointerup', 0, 0, 10, { pointerId: 2 });
  doing(() => foot.click());
  expect(clicks).toEqual(['foot']);
  letGo(90, head);
  expect(clicks).toEqual(['foot']);
  expect(ends).toHaveLength(1);
  pressOn(head);
  expect(clicks).toEqual(['foot', 'head']);
  expect(kept('selectstart')).toBe(true);
});

test('where there is nothing to pull after all a press stays a press', () => {
  const { clicks, head } = set({ after: 6 });
  hand('pointerdown', 0, 0, 0, {}, head);
  hand('pointermove', 5);
  letGo(5, head);
  // What is pulled says that it is over.
  hand('pointerdown', 0, 0, 10, {}, head);
  hand('pointermove', 600);
  frame();
  letGo(600, head);
  // The same before the next frame has come.
  hand('pointerdown', 0, 0, 10, {}, head);
  hand('pointermove', 600);
  letGo(600, head);
  expect(clicks).toEqual(['head', 'head', 'head']);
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
