import { useRef } from 'react';

import { draw, type Drawn } from '../../../../../dev/fake-page';
import { frame, newHand } from '../../../../../dev/fake-hand';

import { useMakesRoom } from './grow';

let page: Drawn;
/** What moved, and from where. */
const went: Record<string, unknown> = {};
const still = window.matchMedia;

/** A bar of 370: "Hint" stands in the middle of what "Ask" leaves, and the pencil beside that. */
function Bar({ ask }: { readonly ask: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useMakesRoom(root, ask);
  return (
    <div ref={root}>
      <div className="mid"><button type="button">Hint</button></div>
      <div className="ends">
        <button type="button">Draw</button>
        {ask ? <button type="button">Ask</button> : null}
      </div>
    </div>
  );
}

beforeEach(() => {
  newHand();
  window.matchMedia = ((query: string) => ({ matches: false, media: query })) as unknown as typeof window.matchMedia;
  const isThere = () => page.box.querySelectorAll('.ends > *').length === 2;
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
    configurable: true,
    get(this: HTMLElement) {
      return { Hint: isThere() ? 89 : 130, Draw: isThere() ? 246 : 326, Ask: 292 }[this.textContent!];
    },
  });
  HTMLElement.prototype.animate = function animate(this: HTMLElement, steps: Keyframe[]) {
    went[this.textContent!] = steps[0];
    return {} as Animation;
  } as unknown as HTMLElement['animate'];
});
afterEach(() => {
  page.end();
  window.matchMedia = still;
  for (const name of Object.keys(went)) delete went[name];
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
  jest.useRealTimers();
});

test('what is left goes to its new place from where it stood, and what comes back fades in', () => {
  page = draw(<Bar ask />);
  frame();
  expect(went).toEqual({});
  page.again(<Bar ask={false} />);
  expect(went).toEqual({ Hint: { transform: 'translateX(-41px)' }, Draw: { transform: 'translateX(-80px)' } });
  frame();
  page.again(<Bar ask />);
  expect(went).toEqual({ Hint: { transform: 'translateX(41px)' }, Draw: { transform: 'translateX(80px)' }, Ask: { opacity: 0 } });
});

test('with less motion everything is in its place at once', () => {
  window.matchMedia = still;
  page = draw(<Bar ask />);
  frame();
  page.again(<Bar ask={false} />);
  expect(went).toEqual({});
});
