import { useState } from 'react';

import { doing, draw, hold, press, type Drawn } from '../../../../dev/fake-page';

import { Side, type SideThread } from './Side';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const THREADS: readonly SideThread[] = ['Vienna', 'London', 'Caro-Kann', 'Sicilian'].map((title) => ({ id: title, title, about: 'A game', state: null, color: 'blue', fen: START, flip: false }));

/** The list as the page has it: a thread that is deleted is gone from it. */
function Page({ deleted }: { readonly deleted: string[] }) {
  const [threads, setThreads] = useState(THREADS);
  const onDelete = (id: string) => {
    deleted.push(id);
    setThreads((now) => now.filter((one) => one.id !== id));
  };
  const nothing = () => undefined;
  return <Side kind="wide" threads={threads} open={null} places={[]} place={null} onOpen={nothing} onRename={nothing} onDelete={onDelete} onPlace={nothing} onSearch={nothing} onNew={nothing} />;
}

let page: Drawn;
afterEach(() => page.end());

const row = (title: string) => page.box.querySelector<HTMLElement>(`[data-row="${title}"] > .thread`)!;

test('Delete that is held down deletes one thread, and each press of its own the next', () => {
  const deleted: string[] = [];
  page = draw(<Page deleted={deleted} />);
  row('Vienna').focus();
  hold('Delete', 5);
  expect(deleted).toEqual(['Vienna']);
  expect(document.activeElement).toBe(row('London'));
  press('Delete');
  expect(deleted).toEqual(['Vienna', 'London']);
});

test('In the drawer the open thread can be taken along, and the others cannot', () => {
  const nothing = () => undefined;
  const taken = jest.fn();
  // The page of the tests has no popovers. The menu is always in it, so opening and closing have nothing to do.
  Object.assign(HTMLElement.prototype, { showPopover: nothing, hidePopover: nothing });
  const drawer = <Side kind="drawer" threads={THREADS} open="Vienna" along={[{ id: 'copy', label: 'Copy the game', run: taken }]} places={[]} place={null} onOpen={nothing} onRename={nothing} onDelete={nothing} onPlace={nothing} onSearch={nothing} onNew={nothing} />;
  page = draw(drawer);
  const items = (title: string) => {
    doing(() => page.box.querySelector<HTMLElement>(`[data-row="${title}"] > .more-of`)!.click());
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };
  expect(items('London').map((one) => one.textContent)).toEqual([expect.stringContaining('Rename'), expect.stringContaining('Delete')]);
  press('Escape');
  const own = items('Vienna');
  expect(own.map((one) => one.textContent)).toEqual([expect.stringContaining('Rename'), 'Copy the game', expect.stringContaining('Delete')]);
  doing(() => own[1]!.click());
  expect(taken).toHaveBeenCalledTimes(1);
});

test('F2 that is held down names a thread once', () => {
  page = draw(<Page deleted={[]} />);
  row('Vienna').focus();
  press('F2', { repeat: true });
  expect(page.box.querySelector('input.rename')).toBeNull();
  press('F2');
  expect(document.activeElement).toBe(page.box.querySelector('input.rename'));
});
