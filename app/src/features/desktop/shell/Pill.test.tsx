/** What the bar at the foot is for somebody who does not see it, and for a finger. */
import { draw, type Drawn } from '../../../../dev/fake-page';
import fixtures from '../../../../dev/fixtures/puzzles.json';

import type { Puzzle, PuzzleSet } from '@/api/types';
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
