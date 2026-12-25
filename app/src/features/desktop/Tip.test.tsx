import { doing, draw, type Drawn } from '../../../dev/fake-page';

import { Tip } from './Tip';

let page: Drawn;

beforeEach(() => {
  jest.useFakeTimers();
  page = draw(
    <>
      <div className="holds">
        <button type="button" data-tip="Pull, or press twice">Edge</button>
      </div>
      <div className="beside" />
      <Tip />
    </>,
  );
});

afterEach(() => {
  page.end();
  jest.useRealTimers();
});

const pointer = (type: string, at: number, buttons = 0) =>
  doing(() => page.box.querySelector('button')!.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { clientX: at, clientY: 0, buttons, pointerType: 'mouse', relatedTarget: null })));
const rests = () => doing(() => jest.advanceTimersByTime(1000));
const tip = () => page.box.querySelector('.tip')?.textContent ?? null;

test('says what a thing does once the pointer rests on it, until it is pressed', () => {
  pointer('pointerover', 10);
  expect(tip()).toBeNull();
  rests();
  expect(tip()).toBe('Pull, or press twice');
  pointer('pointerdown', 10, 1);
  expect(tip()).toBeNull();
});

test('says nothing while the thing is pulled, when the browser brings the pointer to it again', () => {
  pointer('pointerover', 10);
  pointer('pointerdown', 10, 1);
  pointer('pointerover', 60, 1);
  rests();
  expect(tip()).toBeNull();
  pointer('pointerover', 200);
  rests();
  expect(tip()).toBe('Pull, or press twice');
});

test('goes when what it is about is moved away, and stays when a list beside it follows by itself', () => {
  const moves = (what: string) => doing(() => page.box.querySelector(what)!.dispatchEvent(new Event('scroll')));
  pointer('pointerover', 10);
  moves('.beside');
  rests();
  moves('.beside');
  expect(tip()).toBe('Pull, or press twice');
  moves('.holds');
  expect(tip()).toBeNull();
});
