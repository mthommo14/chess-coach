/** Setting up a position with the keyboard. */
import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { visit } from '../drive/actions';
import { UnderPlace } from './Page';
import { SetUp } from './play/SetUp';

let drawn: Drawn;
let under: HTMLElement;
beforeEach(() => {
  Object.assign(window, { visualViewport: null });
  globalThis.fetch = () => new Promise(() => undefined);
  under = document.body.appendChild(document.createElement('div'));
  doing(() => visit('play', 'setup'));
  drawn = draw(<UnderPlace value={under}><SetUp /></UnderPlace>);
});
afterEach(() => {
  drawn.end();
  under.remove();
});

test('each tray is one stop, at the piece that is ready, and the arrow keys go along it', () => {
  const stops = () => [...document.querySelectorAll('.trays button[tabindex="0"]')].map((one) => one.getAttribute('aria-label'));
  expect(stops()).toEqual(['black king', 'white king']);
  doing(() => document.querySelector<HTMLElement>('.trays [aria-label="white king"]')!.focus());
  press('ArrowRight');
  press('ArrowRight');
  expect(document.activeElement?.getAttribute('aria-label')).toBe('white rook');
  doing(() => (document.activeElement as HTMLElement).click());
  doing(() => (document.activeElement as HTMLElement).blur());
  expect(stops()).toEqual(['black king', 'white rook']);
});
