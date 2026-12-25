import { draw } from '../../../../dev/fake-page';

import { START_FEN } from '../store/model';
import { DeskBoard } from './DeskBoard';

test.each([
  ['alone', null, START_FEN, 'Chessboard, White to move'],
  ['one of two', 'The game', START_FEN, 'The game, chessboard, White to move'],
  ['one whose game is still on its way', 'The game', null, 'The game, chessboard, still empty'],
])('a board is read as what it is: %s', (_, name, fen, says) => {
  const page = draw(<DeskBoard name={name} fen={fen} orientation="white" size={400} interactive={false} onMove={() => undefined} />);
  expect(page.box.querySelector('[role=grid]')!.getAttribute('aria-label')).toBe(says);
  page.end();
});
