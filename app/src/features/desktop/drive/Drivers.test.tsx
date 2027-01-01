/** What a board is given without a press: the moves of its game, in a thread and beside a page. */
import { act } from 'react';

import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { api, ApiError } from '@/api/client';
import type { GameReview, Walk } from '@/api/types';

import { clockFor } from '../board/play/clock';
import { provide } from '../resource';
import { START_FEN, type PlaySubject } from '../store/model';
import { gameForTwo, playEnding } from '../store/play';
import { gameBoard } from '../store/subjects';
import { newId, workspace } from '../store/workspace';
import { toastNow } from '../toast';
import { walkStep } from '../store/walk';
import { goOn, leaveLibrary, lookAt, openGame, openWalk, pause, playAgain, playOnBoard, resign, startGame, stepBy, takeBack, visit, write } from './actions';
import { useBrilliant } from './data';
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

describe('the clock, when something in the game is taken back,', () => {
  const clock = () => (workspace.onShow().subject as PlaySubject).clock!;
  const pass = (seconds: number) => doing(() => void jest.advanceTimersByTime(seconds * 1000));
  const undo = () => doing(() => toastNow()!.action!.run());

  /** White has moved, and Black has thought for three seconds. */
  beforeEach(() => {
    doing(() => startGame(gameForTwo(newId(), { clock: clockFor('5'), turns: false })));
    doing(() => playOnBoard('e2e4'));
    pass(3);
  });

  test('stood until that was taken back, and goes on from there', () => {
    doing(resign);
    pass(9);
    undo();
    expect(playEnding(workspace.onShow())).toBeNull();
    pass(2);
    doing(() => playOnBoard('e7e5'));
    expect(clock()).toMatchObject({ white: 300_000, black: 295_000 });
  });

  test('takes from each side what that side has used, when a move is taken back', () => {
    doing(() => playOnBoard('e7e5'));
    pass(4);
    doing(takeBack);
    pass(2);
    doing(() => playOnBoard('d7d5'));
    expect(clock()).toMatchObject({ white: 296_000, black: 295_000 });
  });

  test('goes on as well when moves were made in the new game before that was taken back', () => {
    doing(() => playAgain());
    doing(() => playOnBoard('d2d4'));
    pass(9);
    undo();
    expect(workspace.onShow().line.moves.map(({ uci }) => uci)).toEqual(['e2e4']);
    pass(2);
    doing(() => playOnBoard('e7e5'));
    expect(clock()).toMatchObject({ white: 300_000, black: 295_000 });
  });
});

test('a game that is asked for at one of its moves opens there: at once when it is known, and with its moves when it is not', async () => {
  const at = () => [moves(), workspace.onShow().line.cursor];
  const two = { ...REVIEW, id: 'g2' };
  const asked = jest.spyOn(api, 'game').mockResolvedValueOnce(two).mockReturnValue(new Promise(() => undefined));
  doing(() => openGame(two, 2));
  expect(at()).toEqual([0, 0]);
  await act(async () => undefined);
  expect(at()).toEqual([3, 2]);
  // The server says nothing more, and need not.
  doing(() => openGame(two, 1));
  expect(at()).toEqual([3, 1]);
  provide('game:g3', { ...REVIEW, id: 'g3' });
  doing(() => openGame({ ...REVIEW, id: 'g3' }, 2));
  expect(at()).toEqual([3, 2]);
  expect(asked).toHaveBeenCalledTimes(1);
});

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

describe.each([
  ['the lesson has asked for by itself', () => void jest.advanceTimersByTime(9000)],
  ['was asked for by a press while it played', () => stepBy(1)],
  ['was asked for by Go on after it was stopped', () => [pause, goOn].forEach((press) => press())],
])('the next step of a lesson, which %s,', (_, asks) => {
  const step = (id: string) =>
    ({
      id: 'walk-1', title: 'The Italian Game', opening: null, note: null, side: 'white', how: 'watch', parts: [], part: '1', step: 1, steps: 9, status: 'going', says: 'Now this.', choices: null,
      board: { id, kind: 'position', fen: START_FEN, orientation: 'white', caption: '', arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null, lead: null },
    }) as unknown as Walk;
  const asked = () => jest.mocked(api.goWalk).mock.calls.length;
  let come: (walk: Walk) => void;
  let fail: (error: Error) => void;

  beforeEach(() => {
    window.matchMedia = () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList;
    jest.spyOn(api, 'goWalk').mockReset().mockImplementation(() => new Promise((resolve, reject) => ([come, fail] = [resolve, reject])));
    doing(() => openWalk('walk-1', 'The Italian Game'));
    doing(() => workspace.change((board) => walkStep(board, step('one'), { plays: true })));
    doing(asks);
    expect(asked()).toBe(1);
  });
  const comes = () => act(async () => come(step('two')));

  test.each([
    ['Pause was pressed', [pause]],
    ['the player began to write', [() => write('Why')]],
    ['Go on was pressed and then Pause', [goOn, pause]],
  ])('waits when %s meanwhile', async (_, presses) => {
    for (const press of presses) doing(press);
    await comes();
    expect(workspace.onShow().subject).toMatchObject({ walk: { board: { id: 'two' } }, going: false });
    doing(() => void jest.advanceTimersByTime(20_000));
    expect(asked()).toBe(1);
  });

  test.each([
    ['nobody stopped it', []],
    ['Go on was pressed after Pause', [pause, goOn]],
  ])('is played when %s', async (_, presses) => {
    for (const press of presses) doing(press);
    expect(asked()).toBe(1);
    await comes();
    doing(() => void jest.advanceTimersByTime(9000));
    expect(asked()).toBe(2);
    await comes();
  });

  test('is asked for again by Go on, and not before, when it could not be had', async () => {
    await act(async () => fail(new ApiError('unavailable', 'Not now.', 503)));
    expect(workspace.onShow().subject).toMatchObject({ walk: { board: { id: 'one' } }, going: false });
    doing(() => void jest.advanceTimersByTime(20_000));
    expect(asked()).toBe(1);
    doing(goOn);
    expect(asked()).toBe(2);
    await comes();
    expect(workspace.onShow().subject).toMatchObject({ walk: { board: { id: 'two' } }, going: true });
  });
});

describe('a page that stood open overnight', () => {
  const asked = () => brilliant.mock.calls.length;
  let brilliant: jest.SpyInstance;
  let puzzles: Drawn;
  function Puzzles() {
    useBrilliant();
    return null;
  }
  beforeEach(async () => {
    brilliant = jest.spyOn(api, 'brilliant').mockResolvedValue({} as never);
    puzzles = draw(<Puzzles />);
    await act(async () => undefined);
  });
  afterEach(() => puzzles.end());
  const looksAgain = (at: string) =>
    act(async () => {
      jest.setSystemTime(new Date(at));
      document.dispatchEvent(new Event('visibilitychange'));
    });

  test('asks for the brilliant move of the new day when it is looked at again, and not before', async () => {
    await looksAgain('2027-03-01T22:00:00+08:00');
    const before = asked();
    await looksAgain('2027-03-01T23:50:00+08:00');
    expect(asked()).toBe(before);
    await looksAgain('2027-03-02T07:30:00+08:00');
    expect(asked()).toBe(before + 1);
  });
});
