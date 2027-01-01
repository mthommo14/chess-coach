/** The chapters of a lesson that the server has worked out late are there without a press. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import { api } from '@/api/client';
import type { Walk } from '@/api/types';

import { START_FEN } from '../store/model';
import { walkStep } from '../store/walk';
import { workspace } from '../store/workspace';
import { openWalk } from './actions';
import { Drivers } from './Drivers';

const part = (id: string, steps: number | null, done = false) => ({ id, name: id, steps, done });
const FIRST = [part('moves', 3), part('next', null)];
const WHOLE = [part('moves', 3), part('next', 4), part('trap', 2)];
const walk = (step: string, parts: Walk['parts']) =>
  ({
    id: 'walk-1', title: 'The Italian Game', opening: null, note: null, side: 'white', how: 'together', parts, part: 'moves', step: 1, steps: 3, status: 'going', says: 'Now this.', choices: null,
    board: { id: step, kind: 'position', fen: START_FEN, orientation: 'white', caption: '', arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null, lead: null },
  }) as unknown as Walk;

let drawn: Drawn;
const asked = jest.spyOn(api, 'walk');
beforeEach(() => {
  jest.useFakeTimers();
  globalThis.fetch = () => new Promise(() => undefined);
  asked.mockReset().mockReturnValue(new Promise(() => undefined));
  drawn = draw(<Drivers beside={null} />);
  doing(() => openWalk('walk-1', 'The Italian Game'));
  puts(walk('one', FIRST));
  asked.mockClear();
});
afterEach(() => {
  drawn.end();
  jest.useRealTimers();
});

const puts = (now: Walk) => doing(() => workspace.change((board) => walkStep(board, now, { plays: false })));
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const now = () => (workspace.onShow().subject as unknown as { walk: Walk }).walk;

test('they come as soon as the server knows them, and the step on the board stays', async () => {
  asked.mockResolvedValueOnce(walk('one', FIRST)).mockResolvedValue(walk('one', WHOLE));
  await pass(2000);
  expect(now().parts).toEqual(FIRST);
  await pass(4000);
  expect(now().parts).toEqual(WHOLE);
  expect(asked).toHaveBeenCalledTimes(2);
  await pass(300_000);
  expect(asked).toHaveBeenCalledTimes(2);
});

test('an answer that comes after the player has gone on changes neither the step nor what is done', async () => {
  let come!: (late: Walk) => void;
  asked.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
  await pass(2000);
  const done = [part('moves', 3, true), part('next', null)];
  puts(walk('two', done));
  await act(async () => come(walk('one', WHOLE)));
  expect(now()).toMatchObject({ board: { id: 'two' }, parts: [part('moves', 3, true), part('next', 4), part('trap', 2)] });
});

test('a server that never gets there is not asked for ever', async () => {
  asked.mockResolvedValue(walk('one', FIRST));
  await pass(600_000);
  expect(asked).toHaveBeenCalledTimes(6);
});
