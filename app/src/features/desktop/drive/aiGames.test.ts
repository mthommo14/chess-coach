import { aiBoard, aiLoaded, aiTitle } from '../store/subjects';
import { newWorkspace } from '../store/threads';
import { conceals, stripOf } from '../store/status';
import type { AiGame } from '@/api/types';
import type { Board, Workspace } from '../store/model';
import { toFollow } from './aiGames';

const side = (id: string, name: string) => ({ id, name, accuracy: null, labels: {}, refused: 0 });
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const E4 = { uci: 'e2e4', san: 'e4', fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1' };
const game = (set: Partial<AiGame> = {}) =>
  ({ id: 'g', status: 'playing', white: side('claude-a', 'Opus 5.6'), black: side('claude-b', 'Opus 5.5'), start_fen: START, thinking: null, pause: null, result: null, ended_by: null, reviewed: 0, turning_ply: null, moves: [E4], ...set }) as unknown as AiGame;
const board = (own: AiGame, id = 'x') => aiLoaded(aiBoard(id, { id: own.id, title: '' }), own);
const strip = (own: AiGame) => {
  const { left, right } = stripOf(board(own), { ai: own });
  return [left, typeof right === 'object' && right ? right.says : right];
};

describe('the games that are asked after', () => {
  const space = (own: readonly Board[], look: Workspace['look'] = null): Workspace => {
    const made = newWorkspace('t', 'b', 0);
    const [thread] = made.threads;
    return { ...made, threads: [{ ...thread!, boards: own, board: own[0]!.id } as typeof thread & object], look, library: look ? 'ai' : null };
  };
  test('the one on show often, and one that goes on elsewhere now and then', () => {
    expect(toFollow(space([board(game()), board(game({ id: 'h' }), 'y')]))).toEqual({ shown: 'g', elsewhere: 'h' });
    expect(toFollow(space([board(game({ status: 'done' })), board(game({ id: 'h', status: 'paused' }), 'y')]))).toEqual({ shown: null, elsewhere: '' });
  });
  test('the game that goes on while another is pointed at on the page', () => {
    const boards = [board(game({ id: 'live' }), 'x'), board(game({ id: 'old', status: 'done' }), 'y')];
    expect(toFollow(space([board(game({ status: 'done' }), 'z')], { of: 'ai', boards, active: 'y' }))).toEqual({ shown: null, elsewhere: 'live' });
  });
});

describe('beside the board', () => {
  test('who thinks, by name', () => expect(strip(game())).toEqual(['Opus 5.5', 'thinking']));
  test('why it waits', () => expect(strip(game({ status: 'paused', pause: { why: 'trouble', message: 'Claude did not answer.' } }))[0]).toBe('Claude did not answer.'));
  test('how it ended', () => expect(strip(game({ status: 'done', result: '1-0', ended_by: 'checkmate' }))[0]).toBe('Checkmate. Opus 5.6 won'));
  test('nobody won', () => expect(strip(game({ status: 'done', result: '1/2-1/2', ended_by: 'stalemate' }))[0]).toBe('Stalemate'));
});

test('what a game is called', () => {
  const title = (white: AiGame['white'], black: AiGame['white']) => aiTitle({ white, black });
  const [opus, three, seven, you] = [side('claude-a', 'Opus 5.6'), side('stockfish-3', 'Stockfish, step 3'), side('stockfish-7', 'Stockfish, step 7'), side('you', 'You')];
  expect(title(opus, three)).toBe('Opus 5.6 against Stockfish, step 3');
  expect(title(three, seven)).toBe('Stockfish, step 3 against step 7');
  expect(title(you, opus)).toBe('You against Opus 5.6');
  expect(title(opus, you)).toBe('Opus 5.6 against you');
});

test('who plays in it is not told how they stand until it is over', () => {
  const mine = { black: side('you', 'You') } as Partial<AiGame>;
  expect(conceals(board(game({ ...mine, status: 'your_move' })))).toBe(true);
  expect(strip(game({ ...mine, status: 'your_move' }))).toEqual(['Your move', 'Evaluation hidden while you play']);
  expect(conceals(board(game({ ...mine, status: 'done' })))).toBe(false);
  expect(conceals(board(game()))).toBe(false);
});
