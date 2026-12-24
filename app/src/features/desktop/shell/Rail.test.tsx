import { useState } from 'react';

import { doing, draw, hold, press, type Drawn } from '../../../../dev/fake-page';

import type { HungBoard, HungThread } from '../store/hanging';
import { START_FEN } from '../store/model';
import { Rail, type BoardEdit, type ThreadEdit } from './Rail';

const boardOf = (name: string): HungBoard => ({ id: name, name, about: '', state: null, fen: START_FEN, flip: false, last: null });
const threadOf = (title: string, hangs: number, state: HungThread['state'] = null, more: readonly string[] = []): HungThread => ({ id: `t-${title}`, title, about: 'A game', state, color: 'walnut', hangs, boards: [title, ...more].map(boardOf), active: title });

const BOARDS = ['The game', 'A try', 'Another try', 'The ending'].map(boardOf);
const THREADS = [threadOf('Vienna', 30, 'Your move', ['A try in it', 'One more']), threadOf('London', 20), threadOf('Sicilian', 10)];
const nothing = () => undefined;
const EDIT: BoardEdit = { onRename: nothing, onClose: nothing, onHang: nothing, onBack: nothing, onAdd: nothing, canCopy: true, onPaste: () => false, onGame: nothing, onSetUp: nothing };
const OF: ThreadEdit = { onOpen: nothing, onRename: nothing, onDelete: nothing, onAway: nothing, onHang: nothing };

/** The rail as the page has it: a board that is closed is gone, and the one after it is on show. */
function Page({ closed = [], first = BOARDS, beside, edit, of, width = 1440, phone = false }: { readonly closed?: string[]; readonly first?: readonly HungBoard[]; readonly beside?: string; readonly edit?: Partial<BoardEdit>; readonly of?: Partial<ThreadEdit>; readonly width?: number; readonly phone?: boolean }) {
  const [boards, setBoards] = useState(first);
  const [active, setActive] = useState(first[0]!.id);
  const onClose = (id: string) => {
    closed.push(id);
    const left = boards.filter((one) => one.id !== id);
    setBoards(left);
    setActive(left[0]!.id);
  };
  return <Rail width={width} phone={phone} color="blue" boards={boards} active={active} beside={beside} edit={{ ...EDIT, onClose, ...edit }} threads={THREADS} of={{ ...OF, ...of }} onBoard={setActive} onNew={nothing} onAll={nothing} />;
}

let page: Drawn;
afterEach(() => page.end());

const tab = (name: string) => page.box.querySelector<HTMLElement>(`[data-board="${name}"]`)!;
const others = () => [...page.box.querySelectorAll<HTMLElement>('nav button.card')];
const goTo = (card: HTMLElement) => doing(() => card.focus());
const at = (type: string, set: MouseEventInit & { readonly pointerType?: string } = {}) => Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, ...set }), { pointerType: set.pointerType ?? 'mouse' });

test('Delete that is held down closes one board, and each press of its own the next', () => {
  const closed: string[] = [];
  page = draw(<Page closed={closed} />);
  goTo(tab('The game'));
  hold('Delete', 5);
  expect(closed).toEqual(['The game']);
  expect(document.activeElement).toBe(tab('A try'));
  press('Delete');
  expect(closed).toEqual(['The game', 'A try']);
});

test('the only board of a thread cannot be closed', () => {
  const closed: string[] = [];
  page = draw(<Page closed={closed} first={BOARDS.slice(0, 1)} />);
  goTo(tab('The game'));
  press('Delete');
  doing(() => tab('The game').dispatchEvent(at('auxclick', { button: 1 })));
  expect(closed).toEqual([]);
});

test('F2 that is held down names a board once, and the arrow keys go on along the boards', () => {
  page = draw(<Page />);
  goTo(tab('The game'));
  press('F2', { repeat: true });
  expect(page.box.querySelector('input.rename')).toBeNull();
  hold('ArrowRight', 2);
  expect(document.activeElement).toBe(tab('The ending'));
  press('F2');
  expect(document.activeElement).toBe(page.box.querySelector('input.rename'));
});

test('a board that lies beside the one on show says so, also to somebody who does not see it', () => {
  page = draw(<Page beside="A try" />);
  expect(tab('A try').getAttribute('aria-label')).toBe('A try, on the table');
  expect(tab('Another try').getAttribute('aria-label')).toBe('Another try');
  expect(['The game', 'A try', 'Another try'].map((name) => tab(name).classList.contains('lies'))).toEqual([true, true, false]);
});

test('as many threads hang there as have room, each says what waits in it, and a press opens it', () => {
  const opened: string[] = [];
  const first = BOARDS.slice(0, 1);
  page = draw(<Page first={first} of={{ onOpen: (id) => opened.push(id) }} />);
  expect(others().map((card) => card.getAttribute('aria-label'))).toEqual(['Vienna, A game, Your move', 'London, A game', 'Sicilian, A game']);
  doing(() => others()[1]!.click());
  expect(opened).toEqual(['t-London']);
  page.again(<Page first={first} width={720} />);
  expect(others()).toHaveLength(2);
  // On a phone the row goes on past the edge of the window, and a finger pulls it along.
  page.again(<Page first={first} width={390} phone />);
  expect(others()).toHaveLength(3);
});

test('the other boards of a thread look out from behind its first, and only that one is there to press', () => {
  page = draw(<Page first={BOARDS.slice(0, 1)} />);
  const [vienna] = page.box.querySelectorAll('nav .pile');
  expect(vienna!.querySelectorAll('.card')).toHaveLength(3);
  expect(vienna!.querySelectorAll('button')).toHaveLength(1);
});

test('a middle press closes a board of the thread, and puts another thread away', () => {
  const closed: string[] = [];
  const away: string[] = [];
  page = draw(<Page closed={closed} of={{ onAway: (id) => away.push(id) }} />);
  doing(() => tab('A try').dispatchEvent(at('auxclick', { button: 1 })));
  doing(() => others()[0]!.dispatchEvent(at('auxclick', { button: 1 })));
  expect(closed).toEqual(['A try']);
  expect(away).toEqual(['t-Vienna']);
});

test('Shift and an arrow key hang a board one place on, and a thread between the two next to it', () => {
  const hung: unknown[] = [];
  page = draw(<Page edit={{ onHang: (id, to) => hung.push([id, to]) }} of={{ onHang: (id, before, after) => hung.push([id, before, after]) }} first={BOARDS.slice(0, 2)} />);
  goTo(tab('The game'));
  press('ArrowRight', { shiftKey: true });
  goTo(others()[0]!);
  press('ArrowRight', { shiftKey: true });
  goTo(others()[1]!);
  press('ArrowLeft', { shiftKey: true });
  expect(hung).toEqual([['The game', 1], ['t-Vienna', 20, 10], ['t-London', null, 30]]);
});

test('a board comes down under a pointer that rests on it, and the next one at once', () => {
  jest.useFakeTimers();
  page = draw(<Page first={BOARDS.slice(0, 1)} />);
  const isDown = () => others().map((card) => card.closest('.pile')!.hasAttribute('data-down'));
  // React hears of a pointer that comes in by the one that is told of everywhere.
  const over = (index: number, from: Element | null) => doing(() => others()[index]!.dispatchEvent(at('pointerover', { clientX: index, relatedTarget: from })));
  const out = (index: number, to: Element | null) => doing(() => others()[index]!.dispatchEvent(at('pointerout', { relatedTarget: to })));
  over(0, null);
  doing(() => jest.advanceTimersByTime(100));
  expect(isDown()).toEqual([false, false, false]);
  doing(() => jest.advanceTimersByTime(100));
  expect(isDown()).toEqual([true, false, false]);
  out(0, others()[1]!);
  expect(isDown()).toEqual([false, true, false]);
  jest.useRealTimers();
});
