import { useState } from 'react';

import { draw, hold, press, type Drawn } from '../../../../dev/fake-page';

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

test('F2 that is held down names a thread once', () => {
  page = draw(<Page deleted={[]} />);
  row('Vienna').focus();
  press('F2', { repeat: true });
  expect(page.box.querySelector('input.rename')).toBeNull();
  press('F2');
  expect(document.activeElement).toBe(page.box.querySelector('input.rename'));
});
