// What a page of the library says of the board beside it, and that the board speaks for itself once it is in a thread.
import { sentenceFor } from '../board/plies';
import { slotOf } from '../board/slots';
import { startTrial } from './layers';
import { START_FEN, type Subject } from './model';
import { positionBoard } from './play';
import { stripOf } from './status';
import { startThread } from './threads';
import { workspace } from './workspace';

const caption = { left: 'Black to play', right: 'Against example_friend, move 15', under: 'What would you play here instead?' };
const board = positionBoard('b', START_FEN, { caption });

test('it stands over and under the board', () => {
  expect(stripOf(board)).toMatchObject({ left: 'Black to play', right: { says: 'Against example_friend, move 15' } });
  expect(sentenceFor(board)).toBe('What would you play here instead?');
});

test('without words for the right, that is the place of Stockfish', () => {
  expect(stripOf({ ...board, caption: { ...caption, right: null } })).toMatchObject({ left: 'Black to play', right: 'engine' });
});

test('there is nothing between them that belongs to a game of its own', () => {
  const game = { kind: 'game', id: 'g', ready: true } as unknown as Subject;
  expect(slotOf({ subject: game })).toBe('graph');
  expect(slotOf({ subject: game, caption })).toBeNull();
});

test('who takes the pieces is told what that means', () => {
  const trial = startTrial(board);
  expect(sentenceFor(trial)).toBe('Try whatever you like. It counts for nothing.');
  expect(stripOf(trial).left).not.toBe('Black to play');
});

test('in a thread the board speaks for itself', () => {
  const space = startThread(workspace.get(), 'new', { boards: [board], active: 'b' }, 0);
  const thread = space.threads.find(({ boards }) => boards.some(({ id }) => id === 'b'))!;
  expect(thread.boards[0]!.caption).toBeUndefined();
  expect(thread.boards[0]!.line).toBe(board.line);
});
