/** A phone whose keyboard comes up: what of the page is there then, and what makes way for it. */
import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';
import { isShown, wear } from '../../../../dev/fake-styles';

import { act } from 'react';

import { newThread } from '../drive/actions';
import { START_FEN } from '../store/model';
import { move } from '../store/moves';
import { positionBoard } from '../store/play';
import { workspace } from '../store/workspace';
import { Alone } from './first/Alone';
import { Workspace } from './Workspace';

const seen = Object.assign(new EventTarget(), { scale: 1, height: 0, offsetTop: 0 });

let page: Drawn;
let bare: () => void;
beforeAll(() => {
  // The listeners of jsdom take only jsdom's own.
  globalThis.AbortController = window.AbortController;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = () => null;
  Object.assign(HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined });
  window.visualViewport = seen as unknown as VisualViewport;
  globalThis.fetch = () => new Promise(() => undefined);
  bare = wear('page.css', 'rail.css', 'pull.css');
});
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  page.end();
  jest.useRealTimers();
});
afterAll(() => bare());

const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const sees = (height: number) =>
  doing(() => {
    seen.height = height;
    seen.dispatchEvent(new Event('resize'));
  });

/** A game on a phone that is held like this. */
async function hold(width: number, height: number) {
  Object.assign(window, { innerWidth: width, innerHeight: height });
  seen.height = height;
  newThread();
  workspace.change((board) => move(positionBoard(board.id, START_FEN), 'e2e4', 0));
  page = draw(<Workspace />);
  await pass(1000);
}

const find = (what: string) => page.box.querySelector<HTMLElement>(what);
const field = () => find('input.rename') as HTMLInputElement | null;
const rename = (around: string) => doing(() => [...find(around)!.querySelectorAll<HTMLElement>('[role=menuitem]')].find((one) => one.textContent?.startsWith('Rename'))!.click());
const typeToCoach = () => doing(() => find('.sheet textarea')!.focus());

test.each([
  ['upright, from the boards at the top', 390, 844, 508, '.rail'],
  ['on its side, from the head of the sheet', 844, 390, 200, '.sheet > .pull-head'],
] as const)('a name can be changed while the keyboard is up, on a phone %s', async (_, width, height, left, around) => {
  await hold(width, height);
  if (around === '.rail') {
    doing(() => find('.rail [data-board]')!.focus());
    press('F2');
  } else rename(around);
  expect(find(around)!.contains(field())).toBe(true);
  sees(left);
  expect([isShown(field()), document.activeElement === field()]).toEqual([true, true]);
  field()!.value = 'The long ending';
  press('Enter');
  expect(workspace.active().name).toBe('The long ending');
  // The keyboard slides away only now, and what has the focus is still there.
  expect([field(), isShown(find(around)), find(around)!.contains(document.activeElement)]).toEqual([null, true, true]);
  sees(height);
  expect(isShown(find(around))).toBe(true);

  // Somebody who types to the coach needs the room.
  typeToCoach();
  sees(left);
  expect(isShown(find(around))).toBe(false);
  sees(height);
  expect(isShown(find(around))).toBe(true);
});

test('on its side only a sheet that goes down to the keys loses its lower corners, and that of a first visit ends over them', async () => {
  const corners = () => getComputedStyle(find('.sheet')!).borderRadius;
  await hold(844, 390);
  const round = corners();
  typeToCoach();
  sees(200);
  expect(corners()).not.toBe(round);
  page.end();
  sees(390);
  page = draw(<Alone board={() => null} under={null}>Who are you?</Alone>);
  expect(corners()).toBe(round);
  sees(200);
  expect(find('.app')!.hasAttribute('data-typing')).toBe(true);
  expect(corners()).toBe(round);
});
