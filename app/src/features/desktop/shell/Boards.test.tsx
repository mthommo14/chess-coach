import { useState } from 'react';

import { draw, hold, press, type Drawn } from '../../../../dev/fake-page';

import { BoardTabs, type BoardTab } from './Boards';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const BOARDS: readonly BoardTab[] = ['The game', 'A try', 'Another try', 'The ending'].map((name) => ({ id: name, name, fen: START, flip: false }));

/** The tabs as the page has them: a board that is closed is gone, and the one after it is on show. */
function Page({ closed }: { readonly closed: string[] }) {
  const [boards, setBoards] = useState(BOARDS);
  const [active, setActive] = useState(BOARDS[0]!.id);
  const nothing = () => undefined;
  const onClose = (id: string) => {
    closed.push(id);
    const left = boards.filter((one) => one.id !== id);
    setBoards(left);
    setActive(left[0]!.id);
  };
  return <BoardTabs boards={boards} active={active} onOpen={setActive} edit={{ onRename: nothing, onClose, onAdd: nothing, canCopy: true, onPaste: () => false, onGame: nothing, onSetUp: nothing }} />;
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
