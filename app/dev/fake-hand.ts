// A pointer for the tests of what is pulled. The page of the tests (fake-page.ts) knows only a mouse, has a clock of its own
// for frames, and no way to hold on to a pointer.
import { doing } from './fake-page';

let time = 0;

/** For `beforeEach`. Timers and frames go by the clock of the test from here on, until `jest.useRealTimers()`. */
export function newHand() {
  jest.useFakeTimers();
  window.requestAnimationFrame = ((step: FrameRequestCallback) => setTimeout(() => step(0), 16)) as unknown as typeof requestAnimationFrame;
  window.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as typeof cancelAnimationFrame;
  Object.assign(globalThis, { requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame });
  HTMLElement.prototype.setPointerCapture = () => undefined;
  time = 0;
}

/** Long enough for the next frame. */
export const frame = () => doing(() => jest.advanceTimersByTime(20));

/** What a pointer does, so many milliseconds after the last thing that it did. */
export function hand(type: string, x: number, y = 0, after = 10, { pointerId = 1 }: { readonly pointerId?: number } = {}, on: Element = document.body) {
  time += after;
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
  Object.defineProperties(event, { timeStamp: { value: time }, pointerId: { value: pointerId } });
  doing(() => on.dispatchEvent(event));
}

/** Takes something at a point and brings it to another, with a frame on the way and one there. It is still in the hand. */
export function pull(on: Element, [fromX, fromY]: readonly [number, number], [x, y]: readonly [number, number]) {
  hand('pointerdown', fromX, fromY, 10, {}, on);
  hand('pointermove', (fromX + x) / 2, (fromY + y) / 2, 100);
  frame();
  hand('pointermove', x, y, 100);
  frame();
}
