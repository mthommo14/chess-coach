import { doing, draw, press, type Drawn } from '../../../../../dev/fake-page';

import { back } from './back';
import { usePinch } from './usePinch';

// The page of the tests knows only a mouse.
globalThis.PointerEvent ??= class extends MouseEvent {
  constructor(type: string, { pointerId, pointerType, ...set }: PointerEventInit) {
    super(type, set);
    Object.assign(this, { pointerId, pointerType });
  }
} as unknown as typeof PointerEvent;

let page: Drawn;
let did: string[];

function Page() {
  usePinch(() => did.push('step back'));
  return (
    <div className="app">
      <main className="stage" onPointerCancel={() => did.push('let go')} />
      <section data-ground="paper" />
      <div data-ground="table">
        <div className="spot">
          <button type="button" data-spot="a" onClick={() => did.push('open a')} />
        </div>
      </div>
    </div>
  );
}

beforeEach(() => {
  did = [];
  page = draw(<Page />);
});
afterEach(() => {
  page.end();
  jest.restoreAllMocks();
});

const on = (what: string) => page.box.querySelector(what)!;

/** Fingers at these heights, all on one thing. True when the page kept it from the browser. */
function touch(type: string, target: Element, ...heights: readonly number[]): boolean {
  const touches = heights.map((clientY) => ({ clientX: 100, clientY, target }));
  return !doing(() => target.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches })));
}
function pinch(target: Element, from: number, to: number): boolean {
  doing(() => target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, pointerType: 'touch' })));
  touch('touchstart', target, 0);
  touch('touchstart', target, 0, from);
  const kept = touch('touchmove', target, 0, to);
  touch('touchend', target, 0);
  return kept;
}

describe('two fingers on the table', () => {
  it('step back once they have come together, and the first has let go of the piece before', () => {
    expect(pinch(on('.stage'), 200, 120)).toBe(true);
    expect(did).toEqual(['let go', 'step back']);
  });

  it('leave the board where it is when they did not come far, or went back', () => {
    pinch(on('.stage'), 200, 190);
    pinch(on('.stage'), 200, 260);
    expect(did).toEqual(['let go', 'let go']);
  });

  it('leave everything where it was after Escape, and when the browser takes them away', () => {
    const stage = on('.stage');
    touch('touchstart', stage, 0, 200);
    touch('touchmove', stage, 0, 100);
    // It is no step out of anything else, and the page goes on keeping the fingers from the browser.
    expect(press('Escape')).toBe(false);
    expect(touch('touchmove', stage, 0, 80)).toBe(true);
    touch('touchend', stage, 0);
    expect(press('Escape')).toBe(true);
    touch('touchstart', stage, 0, 200);
    touch('touchmove', stage, 0, 100);
    touch('touchcancel', stage);
    expect(did).toEqual([]);
    pinch(stage, 200, 100);
    expect(did).toEqual(['let go', 'step back']);
  });

  it('are not a pen that draws and the hand that rests beside it', () => {
    const [stage, touches] = [on('.stage'), [{ clientX: 100, clientY: 0 }, { clientX: 100, clientY: 200, touchType: 'stylus' }]];
    for (const [type, y] of [['touchstart', 200], ['touchmove', 80], ['touchend', 80]] as const) {
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: touches.map((one, index) => ({ ...one, clientY: index * y, target: stage })) });
      doing(() => stage.dispatchEvent(event));
    }
    expect(did).toEqual([]);
  });

  it('are the browser’s on a sheet, where they make the page larger', () => {
    expect(pinch(on('section'), 200, 100)).toBe(false);
    expect(did).toEqual([]);
  });

  it('bring the board between them forward as they go apart, once', () => {
    jest.spyOn(back, 'now').mockReturnValue({ turn: 1, board: { x: 0, y: 0, w: 1, h: 1 }, beside: null, down: 0 });
    document.elementFromPoint = () => on('[data-spot]');
    const spot = on('[data-spot]');
    touch('touchstart', spot, 0, 100);
    touch('touchmove', spot, 0, 110);
    expect(did).toEqual([]);
    touch('touchmove', spot, 0, 130);
    touch('touchmove', spot, 0, 160);
    touch('touchend', spot);
    expect(did).toEqual(['open a']);
  });

  it('open nothing any more after Escape', () => {
    jest.spyOn(back, 'now').mockReturnValue({ turn: 1, board: { x: 0, y: 0, w: 1, h: 1 }, beside: null, down: 0 });
    document.elementFromPoint = () => on('[data-spot]');
    touch('touchstart', on('[data-spot]'), 0, 100);
    press('Escape');
    touch('touchmove', on('[data-spot]'), 0, 160);
    touch('touchend', on('[data-spot]'));
    expect(did).toEqual([]);
  });

  it('go back to the table where no board is between them', () => {
    const leave = jest.spyOn(back, 'leave').mockImplementation(() => undefined);
    jest.spyOn(back, 'now').mockReturnValue({ turn: 1, board: { x: 0, y: 0, w: 1, h: 1 }, beside: null, down: 0 });
    document.elementFromPoint = () => null;
    pinch(on('.app > [data-ground="table"]'), 100, 200);
    expect(leave).toHaveBeenCalledTimes(1);
  });
});
