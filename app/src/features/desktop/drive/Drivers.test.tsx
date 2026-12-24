/** What a board is given without a press: the moves of its game, in a thread and beside a page. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import type { GameReview } from '@/api/types';

import { provide } from '../resource';
import { START_FEN } from '../store/model';
import { gameBoard } from '../store/subjects';
import { workspace } from '../store/workspace';
import { leaveLibrary, lookAt, openGame, visit } from './actions';
import { Drivers } from './Drivers';

const REVIEW = {
  id: 'g1', analysed: false, outcome: 'won', color: 'white', opponent: 'example_friend', players: null, start_fen: START_FEN, line: [], moments: [],
  moves: ['e2e4', 'e7e5', 'd1h5'].map((uci, index) => ({ uci, san: uci, by: index % 2 === 0 ? 'you' : 'opponent', label: 'Good', ply: index + 1, fen_before: '' })),
} as unknown as GameReview;

let drawn: Drawn;
beforeEach(() => {
  jest.useFakeTimers();
  // Nobody answers. What the boards need is put there by the test.
  globalThis.fetch = () => new Promise(() => undefined);
  drawn = draw(<Drivers beside={null} />);
});
afterEach(() => {
  drawn.end();
  jest.useRealTimers();
});

const moves = () => workspace.onShow().line.moves.length;

test('a game in a thread is given its moves, and one beside a page is left to the page, which says at which move it stands', () => {
  doing(() => openGame({ ...REVIEW, color: 'white' }));
  expect(moves()).toBe(0);
  doing(() => provide('game:g1', REVIEW));
  expect(moves()).toBe(3);
  doing(() => {
    visit('games');
    lookAt([gameBoard('beside', REVIEW)]);
  });
  expect(workspace.onShow().id).toBe('beside');
  expect(moves()).toBe(0);
  doing(leaveLibrary);
  expect(moves()).toBe(3);
});
