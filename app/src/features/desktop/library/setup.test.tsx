/** Setting up a position with the keyboard. */
import { act } from 'react';

import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { setUpForGame } from '../board/play/open';
import { leaveLibrary, pasteBoard, visit } from '../drive/actions';
import { START_FEN } from '../store/model';
import { workspace } from '../store/workspace';
import { UnderPlace } from './Page';
import { SetUp } from './play/SetUp';

let drawn: Drawn;
let under: HTMLElement;
const open = () => act(async () => void (drawn = draw(<UnderPlace value={under}><SetUp /></UnderPlace>)));
beforeEach(async () => {
  Object.assign(window, { visualViewport: null });
  globalThis.fetch = () => new Promise(() => undefined);
  under = document.body.appendChild(document.createElement('div'));
  doing(() => visit('play', 'setup'));
  await open();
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

test('the board lies as whoever is to move in the position sees it, whoever is to move in the thread', async () => {
  drawn.end();
  doing(() => {
    leaveLibrary();
    pasteBoard('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1');
    setUpForGame(START_FEN);
  });
  await open();
  expect(workspace.onShow().orientation).toBe('white');
});
