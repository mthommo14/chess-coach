/** Going into a place of a page and back out of it, and back to a page from what was opened on it. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act, useRef } from 'react';

import { closeLibrary, openLibrary } from '../store/threads';
import { useWorkspace, workspace } from '../store/workspace';
import { useArrival } from './arrive';

let mockBack = false;
jest.mock('../shell/history', () => ({ wentBack: () => mockBack }));

function Notes({ ready }: { readonly ready: boolean }) {
  const { at } = useWorkspace();
  const place = useRef<HTMLDivElement>(null);
  const arrival = useArrival(at, place);
  return (
    <div ref={place} {...arrival}>
      {ready ? null : <div className="skeleton" />}
      {ready && at === null ? ['Forks', 'Pins', 'Skewers'].map((name) => <button key={name} type="button">{name}</button>) : <h1>{at}</h1>}
    </div>
  );
}
function App({ ready = true }: { readonly ready?: boolean }) {
  const { library } = useWorkspace();
  return library ? <div className="leaf"><div className="scroll" tabIndex={-1}><Notes ready={ready} /></div></div> : null;
}

let drawn: Drawn;
beforeAll(() => {
  HTMLElement.prototype.scrollTo = function scrollTo(this: HTMLElement, to?: ScrollToOptions | number) {
    this.scrollTop = (to as ScrollToOptions).top!;
  };
});
beforeEach(() => {
  mockBack = false;
  drawn = draw(<App />);
});
afterEach(() => {
  leave();
  drawn.end();
});

const visit = (at: string | null = null) => doing(() => workspace.update((space) => openLibrary(space, 'encyclopedia', at)));
const leave = () => doing(() => workspace.update(closeLibrary));
const scroll = () => drawn.box.querySelector<HTMLElement>('.scroll')!;
const on = () => document.activeElement!.textContent;
/** Far down on the page, on one of its things. */
const press = (name: string) =>
  doing(() => {
    scroll().scrollTop = 300;
    [...drawn.box.querySelectorAll('button')].find((one) => one.textContent === name)!.click();
  });

test('a place inside a page begins at its top, and the way out of it ends at what was pressed', () => {
  visit();
  press('Pins');
  visit('tactics/pin');
  expect([scroll().scrollTop, on()]).toEqual([0, 'tactics/pin']);
  visit();
  expect([scroll().scrollTop, on()]).toEqual([300, 'Pins']);
});

test('the Back of the browser leads from a board to where the page was left, once its things are there', async () => {
  visit();
  press('Skewers');
  leave();
  mockBack = true;
  drawn.again(<App ready={false} />);
  visit();
  expect(scroll().scrollTop).toBe(0);
  await act(async () => drawn.again(<App />));
  expect([scroll().scrollTop, on()]).toEqual([300, 'Skewers']);
});

test('any other way to a page begins at its top', () => {
  visit();
  press('Pins');
  leave();
  visit();
  expect(scroll().scrollTop).toBe(0);
  expect(on()).not.toBe('Pins');
});
