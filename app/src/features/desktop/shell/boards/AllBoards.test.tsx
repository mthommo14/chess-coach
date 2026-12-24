import { useState } from 'react';

import { doing, draw, hold, press, write, type Drawn } from '../../../../../dev/fake-page';

import type { HungThread } from '../../store/hanging';
import { START_FEN } from '../../store/model';
import { showToast } from '../../toast';
import { AllBoards, type AllEdit } from './AllBoards';
import { back, useTypedBack, type BackNow } from './back';
import { fieldOfBoards, FindBoard } from './FindBoard';

const threadOf = (title: string, names: readonly string[], state: HungThread['state'] = null): HungThread => ({
  id: title,
  title,
  about: 'A game',
  state,
  color: 'walnut',
  hangs: 1,
  boards: names.map((name) => ({ id: `${title}: ${name}`, name, about: '', state: null, fen: START_FEN, flip: false, last: null })),
  active: `${title}: ${names[0]!}`,
});
const THREADS = [threadOf('Scotch', ['The game', 'A try', 'The ending']), threadOf('Vienna', ['Board', 'Gambit'], 'New answer'), threadOf('London', ['Board'])];
const NOW: BackNow = { turn: 1, board: { x: 0, y: 0, w: 1, h: 1 }, beside: null, down: 0 };

/** All of them as the page has them, with the field of the pill. What is done with them is written down, and gone is gone. */
function Page({ did, first = THREADS, phone = false }: { readonly did: string[]; readonly first?: readonly HungThread[]; readonly phone?: boolean }) {
  const [threads, setThreads] = useState(first);
  const say = (what: string) => (...of: readonly unknown[]) => void did.push([what, ...of].join(' '));
  const of: AllEdit = {
    onOpen: say('open'),
    onBeside: phone ? undefined : say('beside'),
    onRenameBoard: say('name'),
    onClose: (board) => {
      say('close')(board);
      setThreads(threads.map((one) => ({ ...one, boards: one.boards.filter(({ id }) => id !== board) })));
    },
    onRenameThread: say('call'),
    onDelete: (thread) => {
      say('delete')(thread);
      setThreads(threads.filter(({ id }) => id !== thread));
    },
  };
  return (
    <>
      <AllBoards now={NOW} leaving={false} typed={useTypedBack()} frame={{ width: 1440, height: 900 }} hold={phone ? 'phone' : 'table'} threads={threads} active="Scotch: The game" beside={null} of={of} />
      <div className="pill"><FindBoard phone={phone} /></div>
    </>
  );
}

let page: Drawn;
afterEach(() => {
  page.end();
  back.type('');
});

const board = (id: string) => page.box.querySelector<HTMLElement>(`[data-spot="${id}"]`)!;
const drawn = () => [...page.box.querySelectorAll<HTMLElement>('[data-spot]')].map((one) => one.dataset.spot);
const at = () => (document.activeElement as HTMLElement).dataset.spot;

test('the keyboard begins at the board on the table, and the arrow keys go along all of them', () => {
  page = draw(<Page did={[]} />);
  expect(at()).toBe('Scotch: The game');
  press('ArrowRight');
  expect(at()).toBe('Scotch: A try');
  press('End');
  expect(at()).toBe('London: Board');
  press('Home');
  expect(at()).toBe('Scotch: The game');
  // One stop of the Tab key for all of them.
  expect(page.box.querySelectorAll('[data-spot][tabindex="0"]')).toHaveLength(1);
});

test('a letter looks for something wherever the keyboard is, Enter opens what fits best, and Escape takes the words away first', () => {
  const did: string[] = [];
  const leave = jest.spyOn(back, 'leave').mockImplementation(() => void did.push('leave'));
  page = draw(<Page did={did} />);
  press('g');
  expect(document.activeElement).toBe(fieldOfBoards());
  write(fieldOfBoards()!, 'gambit');
  expect(drawn()).toEqual(['Vienna: Board', 'Vienna: Gambit']);
  expect(page.box.querySelector('[data-meant]')).toBe(board('Vienna: Gambit'));
  press('Enter');
  press('Escape');
  expect(drawn()).toHaveLength(6);
  press('Escape');
  expect(did).toEqual(['open Vienna Vienna: Gambit', 'leave']);
  leave.mockRestore();
});

test('from the field the arrow down goes to what was found', () => {
  page = draw(<Page did={[]} />);
  press('l');
  write(fieldOfBoards()!, 'london');
  press('ArrowLeft');
  expect(document.activeElement).toBe(fieldOfBoards());
  press('ArrowDown');
  expect(at()).toBe('London: Board');
});

test('the B that opened all of this writes nothing while it is held down', () => {
  page = draw(<Page did={[]} />);
  press('b', { repeat: true });
  expect(at()).toBe('Scotch: The game');
});

test('Delete closes one of several boards and deletes a thread with one, once for each press, and the keyboard is at the next', () => {
  const did: string[] = [];
  page = draw(<Page did={did} />);
  press('ArrowRight');
  hold('Delete', 4);
  expect(did).toEqual(['close Scotch: A try']);
  expect(at()).toBe('Scotch: The ending');
  press('End');
  press('Delete');
  expect(did.at(-1)).toBe('delete London');
  expect(at()).toBe('Vienna: Gambit');
});

test('Ctrl Z takes back what the pill offers to undo, as long as nothing is typed', () => {
  const did: string[] = [];
  page = draw(<Page did={did} />);
  doing(() => showToast('Deleted.', { action: { label: 'Undo', run: () => did.push('undo') } }));
  press('z', { ctrlKey: true });
  expect(did).toEqual(['undo']);
});

test('F2 names the board, or the thread where it is the only one', () => {
  const did: string[] = [];
  page = draw(<Page did={did} />);
  press('F2');
  const field = document.activeElement as HTMLInputElement;
  expect(field.getAttribute('aria-label')).toBe('Name of this board');
  write(field, 'My game');
  press('Enter');
  expect(did).toEqual(['name Scotch: The game My game']);
  expect(at()).toBe('Scotch: The game');
  press('End');
  press('F2');
  expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toBe('Name of this thread');
});

test('a thread says once what waits in it, and one board says no name twice', () => {
  page = draw(<Page did={[]} first={[...THREADS, threadOf('Italian', ['Board'], 'Your move')]} />);
  const words = (title: string) => page.box.querySelector<HTMLElement>(`section[aria-label="${title}"]`)!.textContent;
  expect(words('Vienna')).toBe('ViennaNew answerBoardGambit');
  expect(words('London')).toBe('LondonA game');
  expect(words('Italian')).toBe('ItalianA gameYour move');
  expect(board('Italian: Board').getAttribute('aria-label')).toBe('Italian, A game, Your move');
});

test('of 200 threads only those in sight are drawn, and the one that the keyboard goes to', () => {
  page = draw(<Page did={[]} first={Array.from({ length: 200 }, (_, index) => threadOf(index === 0 ? 'Scotch' : `Thread ${index}`, ['The game']))} />);
  expect(drawn().length).toBeLessThan(45);
  press('End');
  expect(at()).toBe('Thread 199: The game');
  expect(drawn().length).toBeLessThan(45);
});
