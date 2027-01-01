import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { useState } from 'react';

import { doing, draw, hold, press, type Drawn } from '../../../../dev/fake-page';
import { frame, hand, newHand, pull } from '../../../../dev/fake-hand';

import { planOf, UNMOVED, type Lying } from '../geometry';
import type { HungBoard, HungThread } from '../store/hanging';
import { START_FEN } from '../store/model';
import { Rail, type BoardEdit, type ThreadEdit } from './Rail';
import { HOLD_MS } from './table/pace';
import { thing, useTable } from './table/things';

const boardOf = (name: string): HungBoard => ({ id: name, name, about: '', state: null, fen: START_FEN, flip: false, last: null });
const threadOf = (title: string, hangs: number, state: HungThread['state'] = null, more: readonly string[] = []): HungThread => ({ id: `t-${title}`, title, about: 'A game', state, color: 'walnut', hangs, boards: [title, ...more].map(boardOf), active: title });

const BOARDS = ['The game', 'A try', 'Another try', 'The ending'].map(boardOf);
const THREADS = [threadOf('Vienna', 30, 'Your move', ['A try in it', 'One more']), threadOf('London', 20), threadOf('Sicilian', 10)];
const nothing = () => undefined;
const EDIT: BoardEdit = { onRename: nothing, onClose: nothing, onHang: nothing, onBack: nothing, onAdd: nothing, canCopy: true, onPaste: nothing, onGame: nothing, onSetUp: nothing };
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

test('the x on a tab does the same, and opens nothing', () => {
  const did: string[] = [];
  page = draw(<Page closed={did} of={{ onAway: (id) => did.push(id), onOpen: (id) => did.push(`open ${id}`) }} />);
  const closes = (card: HTMLElement) => card.querySelector<HTMLElement>('.closes')!;
  const clicks = (card: HTMLElement) => {
    for (const type of ['pointerdown', 'pointerup', 'click']) doing(() => closes(card).dispatchEvent(at(type)));
  };
  clicks(tab('A try'));
  clicks(others()[0]!);
  expect(did).toEqual(['A try', 't-Vienna']);
  // The board on the table can go as well, and the tab is still called what its board is.
  expect(tab('The game').getAttribute('aria-label')).toBe('The game');
  clicks(tab('The game'));
  expect(did.at(-1)).toBe('The game');
  // The only board of a thread has none.
  page.end();
  page = draw(<Page first={BOARDS.slice(0, 1)} />);
  expect(closes(tab('The game'))).toBeNull();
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

describe('a menu of the edge', () => {
  let style: HTMLStyleElement;
  beforeEach(() => {
    // The page of the tests has no popovers. The menus are always in it, so opening and closing have nothing to do.
    Object.assign(HTMLElement.prototype, { showPopover: nothing, hidePopover: nothing });
    style = document.head.appendChild(document.createElement('style'));
    // It cannot read a rule within a rule either.
    style.textContent = readFileSync(join(__dirname, '../styles/rail.css'), 'utf8').replace(/&[^{}]*\{[^{}]*\}/g, '');
  });
  afterEach(() => style.remove());
  const menu = (title: string) => page.box.querySelector<HTMLElement>(`[role="menu"][aria-label="${title}"]`)!;
  const heard = (of: Element) => getComputedStyle(of).pointerEvents;

  test('leads to the window for something from somewhere else, and opens none of its own where nothing can be pressed', () => {
    const pastes = jest.fn();
    page = draw(<Page edit={{ onPaste: pastes }} />);
    const item = [...menu('Something new').querySelectorAll<HTMLElement>('[role="menuitem"]')].find((one) => one.textContent === 'Paste a game or a position')!;
    doing(() => item.click());
    expect(pastes).toHaveBeenCalledTimes(1);
    const [rail] = page.box.children;
    expect(heard(rail!)).toBe('none');
    expect(rail!.querySelector('dialog, textarea')).toBeNull();
  });

  test('takes every press on it, also beside what can be chosen, and the edge around it lets them through', () => {
    page = draw(<Page />);
    for (const title of ['Something new', 'Board', 'Thread']) {
      expect([title, heard(menu(title)), heard(menu(title).parentElement!)]).toEqual([title, 'auto', 'none']);
    }
    expect(heard(menu('Something new').querySelector('small')!)).toBe('auto');
  });
});

describe('a board that is pulled off the edge', () => {
  const ALONE: Lying = {};
  let did: string[];
  /** The rail over the table that a board is pulled down to. */
  function OverTable() {
    useTable(planOf({ width: 1440, height: 900 }), ALONE, UNMOVED);
    const say = (what: string) => (id: string) => void did.push(`${what} ${id}`);
    return <><main ref={thing('board')} /><Page edit={{ onBeside: say('beside'), onHang: say('hang') }} of={{ onOpen: say('open') }} /></>;
  }
  beforeEach(() => {
    newHand();
    did = [];
    page = draw(<OverTable />);
  });
  afterEach(() => jest.useRealTimers());

  /** The pointer goes up over the board, and the browser takes the whole for a click on it. */
  const letGo = (card: HTMLElement) => {
    hand('pointerup', 900, 300);
    doing(() => card.click());
  };
  const onShow = () => page.box.querySelector('[role="tab"][aria-selected="true"]')!.getAttribute('data-board');
  const lies = () => page.box.querySelector<HTMLElement>('main')!.style.transform;

  test('lies beside the one on the table where it is let go, and one of another thread is opened, once', () => {
    pull(tab('A try'), [200, 20], [900, 300]);
    letGo(tab('A try'));
    const [vienna] = others();
    pull(vienna!, [700, 20], [900, 300]);
    letGo(vienna!);
    expect(did).toEqual(['beside A try', 'open t-Vienna']);
    expect(onShow()).toBe('The game');
  });

  test('is put back by Escape with everything where it was, and what is let go after that opens nothing', () => {
    const before = lies();
    for (const card of [tab('A try'), others()[0]!]) {
      pull(card, [200, 20], [900, 300]);
      press('Escape');
      expect([lies(), page.box.querySelector('.room'), card.style.transform]).toEqual([before, null, '']);
      doing(() => jest.advanceTimersByTime(2000));
      letGo(card);
    }
    expect(did).toEqual([]);
    expect(onShow()).toBe('The game');
    // The next press is one, and so is Enter.
    hand('pointerdown', 200, 20, 10, {}, tab('A try'));
    letGo(tab('A try'));
    expect(onShow()).toBe('A try');
    pull(others()[0]!, [700, 20], [900, 300]);
    press('Escape');
    hand('pointerup', 900, 300);
    frame();
    goTo(others()[0]!);
    press('Enter');
    doing(() => others()[0]!.click());
    expect(did).toEqual(['open t-Vienna']);
  });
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

test('a board of a page comes down under a finger that stays, and goes up again with the finger', () => {
  jest.useFakeTimers();
  const opened: string[] = [];
  page = draw(<Rail width={390} phone color="blue" boards={BOARDS} active="The game" threads={[]} of={OF} onBoard={(id) => opened.push(id)} onNew={nothing} onAll={nothing} />);
  const finger = { clientX: 200, clientY: 20, pointerType: 'touch' };
  const isDown = () => tab('A try').hasAttribute('data-down');
  const touch = (ms: number) => {
    doing(() => tab('A try').dispatchEvent(at('pointerdown', finger)));
    doing(() => jest.advanceTimersByTime(ms));
    const was = isDown();
    doing(() => tab('A try').dispatchEvent(at('pointerup', finger)));
    doing(() => tab('A try').dispatchEvent(at('click', { ...finger, detail: 1 })));
    doing(() => jest.advanceTimersByTime(1000));
    return [was, isDown()];
  };
  expect(touch(HOLD_MS)).toEqual([true, false]);
  expect(opened).toEqual([]);
  // A short press goes to it, as before.
  expect(touch(50)).toEqual([false, false]);
  expect(opened).toEqual(['A try']);
  jest.useRealTimers();
});

test('a finger that stayed on a board opens its menu and not the board, and Enter opens the board after that', () => {
  jest.useFakeTimers();
  const opened: string[] = [];
  page = draw(<Page of={{ onOpen: (id) => opened.push(id) }} />);
  const [vienna] = others();
  const finger = { clientX: 700, clientY: 20, pointerType: 'touch' };
  doing(() => vienna!.dispatchEvent(at('pointerdown', finger)));
  doing(() => jest.advanceTimersByTime(HOLD_MS));
  doing(() => vienna!.dispatchEvent(at('pointerup', finger)));
  doing(() => vienna!.dispatchEvent(at('click', { ...finger, detail: 1 })));
  expect(opened).toEqual([]);
  // A key makes a click without a pointer, and the browser counts none.
  doing(() => vienna!.click());
  expect(opened).toEqual(['t-Vienna']);
  jest.useRealTimers();
});
