import { act } from 'react';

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
      <div data-tip="White 62%, Black 38%." data-explains="">62</div>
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

test('tells a finger what only explains itself, until the next touch, and what is new of it at once', async () => {
  const bar = page.box.querySelector<HTMLElement>('[data-explains]')!;
  const finger = (type: string, on: Element = bar) => doing(() => on.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { clientX: 0, clientY: 0, pointerType: 'touch', relatedTarget: null })));
  const press = (on?: Element) => {
    for (const type of ['pointerover', 'pointerdown', 'pointerup', 'pointerout', 'focusout']) finger(type, on);
  };
  press();
  expect(tip()).toBe('White 62%, Black 38%.');
  await act(async () => {
    bar.dataset.tip = 'White 70%, Black 30%.';
    await Promise.resolve();
  });
  expect(tip()).toBe('White 70%, Black 30%.');
  press();
  expect(tip()).toBeNull();
  press();
  press(page.box.querySelector('.beside')!);
  expect(tip()).toBeNull();
  // A button does what it does, and says nothing about it.
  press(page.box.querySelector('button')!);
  rests();
  expect(tip()).toBeNull();
});

test('tells a pen the same, also when it rested there first', () => {
  const bar = page.box.querySelector<HTMLElement>('[data-explains]')!;
  const pen = (type: string, at = 1) => doing(() => bar.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { clientX: at, clientY: 0, pointerType: 'pen', relatedTarget: null })));
  pen('pointerdown');
  expect(tip()).toBe('White 62%, Black 38%.');
  pen('pointerout');
  expect(tip()).toBe('White 62%, Black 38%.');
  pen('pointerdown');
  expect(tip()).toBeNull();
  pen('pointerout');
  // Over the glass it shows where it is before it comes down.
  pen('pointerover', 2);
  rests();
  expect(tip()).toBe('White 62%, Black 38%.');
  pen('pointerdown', 2);
  expect(tip()).toBe('White 62%, Black 38%.');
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
