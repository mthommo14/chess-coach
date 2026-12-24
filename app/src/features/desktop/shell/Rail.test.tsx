import { useState } from 'react';

import { doing, draw, hold, press, type Drawn } from '../../../../dev/fake-page';

import { BoardTabs, Rail, type BoardEdit, type RailBoard, type RailThread } from './Rail';

const BOARDS: readonly RailBoard[] = ['The game', 'A try', 'Another try', 'The ending'].map((name) => ({ id: name, name }));
const nothing = () => undefined;
const EDIT: BoardEdit = { onRename: nothing, onClose: nothing, onAdd: nothing, canCopy: true, onPaste: () => false, onGame: nothing, onSetUp: nothing };

/** The tabs as the page has them: a board that is closed is gone, and the one after it is on show. */
function Page({ closed, first = BOARDS }: { readonly closed: string[]; readonly first?: readonly RailBoard[] }) {
  const [boards, setBoards] = useState(first);
  const [active, setActive] = useState(BOARDS[0]!.id);
  const onClose = (id: string) => {
    closed.push(id);
    const left = boards.filter((one) => one.id !== id);
    setBoards(left);
    setActive(left[0]!.id);
  };
  return <BoardTabs color="blue" boards={boards} active={active} onOpen={setActive} edit={{ ...EDIT, onClose }} />;
}

let page: Drawn;
afterEach(() => page.end());

const tab = (name: string) => page.box.querySelector<HTMLElement>(`[data-board="${name}"]`)!;

test('Delete that is held down closes one board, and each press of its own the next', () => {
  const closed: string[] = [];
  page = draw(<Page closed={closed} />);
  tab('The game').focus();
  hold('Delete', 5);
  expect(closed).toEqual(['The game']);
  expect(document.activeElement).toBe(tab('A try'));
  press('Delete');
  expect(closed).toEqual(['The game', 'A try']);
});

test('the only board of a thread cannot be closed', () => {
  const closed: string[] = [];
  page = draw(<Page closed={closed} first={BOARDS.slice(0, 1)} />);
  tab('The game').focus();
  press('Delete');
  expect(closed).toEqual([]);
});

test('F2 that is held down names a board once, and the arrow keys go on along the tabs', () => {
  page = draw(<Page closed={[]} />);
  tab('The game').focus();
  press('F2', { repeat: true });
  expect(page.box.querySelector('input.rename')).toBeNull();
  hold('ArrowRight', 2);
  expect(document.activeElement).toBe(tab('The ending'));
  press('F2');
  expect(document.activeElement).toBe(page.box.querySelector('input.rename'));
});

test('as many threads hang there as have room, each says what waits in it, and a press opens it', () => {
  const threads: readonly RailThread[] = ['Vienna', 'London', 'Sicilian'].map((title, index) => ({ id: title, title, about: 'A game', state: index === 0 ? 'Your move' : null, color: 'walnut' }));
  const opened: string[] = [];
  const rail = (width: number, phone = false) => <Rail width={width} phone={phone} color="blue" boards={BOARDS.slice(0, 1)} active="The game" edit={EDIT} threads={threads} onBoard={nothing} onThread={(id) => opened.push(id)} onNew={nothing} onAll={nothing} />;
  page = draw(rail(1440));
  const cards = () => [...page.box.querySelectorAll<HTMLElement>('nav .card')];
  expect(cards().map((card) => card.getAttribute('aria-label'))).toEqual(['Vienna, A game, Your move', 'London, A game', 'Sicilian, A game']);
  doing(() => cards()[1]!.click());
  expect(opened).toEqual(['London']);
  page.again(rail(700));
  expect(cards()).toHaveLength(2);
  // A phone has only the boards of its thread up there.
  page.again(rail(390, true));
  expect(cards()).toHaveLength(0);
});
