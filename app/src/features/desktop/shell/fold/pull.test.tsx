import { doing, draw, type Drawn } from '../../../../../dev/fake-page';

import { planOf } from '../../geometry';
import { table } from '../table/things';
import { menu } from './menu';
import { heldAt, usePulledMenu } from './pull';

let page: Drawn;
let time = 0;

/** One finger, some milliseconds after the last thing that it did. */
function finger(type: 'down' | 'move' | 'up', x: number, y: number, after = 100) {
  time += after;
  const event = new MouseEvent(`pointer${type}`, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
  Object.defineProperties(event, { timeStamp: { value: time }, pointerId: { value: 1 } });
  doing(() => (type === 'down' ? page.box.querySelector('i')! : document.body).dispatchEvent(event));
  doing(() => jest.advanceTimersByTime(20));
}

function pull(...points: readonly (readonly [number, number])[]) {
  finger('down', ...points[0]!);
  for (const point of points.slice(1)) finger('move', ...point);
}

beforeEach(() => {
  jest.useFakeTimers();
  window.requestAnimationFrame = ((step: FrameRequestCallback) => setTimeout(() => step(0), 16)) as unknown as typeof requestAnimationFrame;
  window.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as typeof cancelAnimationFrame;
  Object.assign(globalThis, { requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame });
  HTMLElement.prototype.setPointerCapture = () => undefined;
  time = 0;
  menu.close();
  menu.folded();
  table.lay(planOf({ width: 390, height: 844 }), 'along');
  function Bar() {
    return <footer {...usePulledMenu()}><i /></footer>;
  }
  page = draw(<Bar />);
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

test('a finger that pulls the bar up has the menu in its hand, and leaves it open without a keyboard', () => {
  pull([200, 800], [200, 780], [200, 600]);
  expect(menu.now()).toMatchObject({ what: 'places', held: true });
  finger('up', 200, 600);
  expect(menu.now()).toMatchObject({ what: 'places', held: false, typing: false });
});

test('a finger that comes back, or that has hardly gone, leaves the bar as it was', () => {
  pull([200, 800], [200, 780], [200, 700], [200, 790]);
  finger('up', 200, 790);
  expect(menu.now()).toBeNull();
});

test('to a side and downwards there is nothing to pull out', () => {
  pull([200, 800], [260, 795]);
  expect(menu.now()).toBeNull();
  finger('up', 260, 795);
  pull([200, 800], [200, 830]);
  expect(menu.now()).toBeNull();
  finger('up', 200, 830);
  expect(menu.now()).toBeNull();
});

test('an open menu is pushed back in, and stays when it was only pulled further up', () => {
  doing(() => menu.open('places', { typing: false }));
  pull([200, 500], [200, 480], [200, 400]);
  finger('up', 200, 400);
  expect(menu.now()).toMatchObject({ held: false });
  pull([200, 500], [200, 520], [200, 700]);
  expect(menu.now()).toMatchObject({ held: true });
  finger('up', 200, 700);
  expect(menu.now()).toBeNull();
});

test('nothing is pulled on a table, where a pointer presses', () => {
  table.lay(planOf({ width: 1440, height: 900 }), 'along');
  pull([700, 860], [700, 700]);
  expect(menu.now()).toBeNull();
});

test('past its height the menu only gives a little, and it is never less than the bar', () => {
  expect(heldAt(-0.4)).toBe(0);
  expect(heldAt(0.4)).toBe(0.4);
  expect(heldAt(1.4)).toBeCloseTo(1.1);
});
