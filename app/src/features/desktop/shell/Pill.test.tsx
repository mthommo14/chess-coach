/** What the bar at the foot is for somebody who does not see it, and for a finger. */
import { draw, type Drawn } from '../../../../dev/fake-page';
import fixtures from '../../../../dev/fixtures/puzzles.json';

import { act } from 'react';

import { api } from '@/api/client';
import type { Path, Puzzle, PuzzleSet, TrainingOptions } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { provide } from '../resource';
import { move } from '../store/moves';
import { actOnPuzzle, setBoard, setLoaded } from '../store/subjects';
import { workspace } from '../store/workspace';
import { Pill } from './Pill';

const PUZZLES = fixtures as unknown as Puzzle[];
const FORK = PUZZLES.find((one) => one.id === 'mine:143211223344:21:missed_chance')!;
const SET = { id: 's1', title: 'My games', count: 2, attempted: 0, puzzles: [FORK, PUZZLES.find((one) => one.id === 'lichess:01K7p')!] } as unknown as PuzzleSet;
const opened = () => actOnPuzzle(setLoaded(setBoard('p', 's1'), SET, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
const solved = () => FORK.solution.slice(0, 3).reduce((board, one, at) => (at % 2 === 0 ? move(board, one.uci, 0) : actOnPuzzle(board, { type: 'auto_move_played', now: 0 })), opened());

let page: Drawn;
beforeAll(() => {
  // Nothing has a size here, and nothing is measured.
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = () => null;
  provide('set:s1', SET);
});
afterEach(() => page.end());
const pill = (room: number) => draw(<Pill phone room={room} boarded away={false} heard={false} raised={false} onAsk={() => undefined} />);

test('the way to the text box keeps its name where there is only room for its sign', () => {
  workspace.change(solved);
  page = pill(300);
  expect(page.box.querySelector<HTMLElement>('.pill')!.dataset.gives).toContain('words');
  expect(page.box.querySelector('.to-ask')!.getAttribute('aria-label')).toBe('Ask');
});

test('after a set the light button begins what is due, and the same puzzles again are beside it', async () => {
  const results = Object.fromEntries(SET.puzzles.map(({ id }) => [id, { result: 'solved', firstTry: true, mistakes: 0, hints: 0 } as const]));
  workspace.change(() => setLoaded(setBoard('p', 's1'), SET, { version: 1, results }, 0));
  provide('path', { now: null, steps: [] } as unknown as Path);
  provide('sets:training', { patterns: [], again: { due: 2, first: { puzzle_id: 'lichess:old' } } } as unknown as TrainingOptions);
  const makes = jest.spyOn(api, 'makeTrainingSet').mockResolvedValue({ id: 's2', title: 'Puzzles that come back' } as PuzzleSet);
  page = pill(1200);
  const button = (words: string) => [...page.box.querySelectorAll('button')].find((one) => one.textContent?.startsWith(words))!;
  expect([button('Once more').className.includes('ink'), button('Next: two').className.includes('ink')]).toEqual([false, true]);
  await act(async () => button('Next: two that come back today').click());
  expect(makes).toHaveBeenCalledWith({ count: 2, again: true });
  expect(workspace.onShow().subject).toMatchObject({ kind: 'puzzles', id: 's2' });
});
