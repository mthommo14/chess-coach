/** "Show me" and "Hint" in the moment in which a move still plays by itself: the press counts, and is for the move after it. */
import type { Lesson, LessonMove, Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import type * as TurnsModule from '../coach/turns';
import type { Board } from '../store/model';
import { move } from '../store/moves';
import { beginDrill, drillOf, lessonBoard, lessonLoaded, sessionOf, setBoard, setLoaded, yourTurn } from '../store/subjects';
import { workspace } from '../store/workspace';
import { hint, showMe } from './actions';

const mockAsk = jest.fn();
jest.mock('../coach/turns', () => ({ ...jest.requireActual<typeof TurnsModule>('../coach/turns'), askIn: (...args: unknown[]) => mockAsk(...args) as unknown }));
jest.mock('../motion', () => ({ reducedMotion: () => true }));

const FORK = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!; // Ne7+ Kh8 Nxc8
const SET = { id: 's1', title: 'My games', count: 1, attempted: 0, puzzles: [FORK] } as unknown as PuzzleSet;

const puts = (board: Board) => workspace.change((now) => ({ ...board, id: now.id }));
const puzzle = () => sessionOf(workspace.onShow())!.puzzle!;
const opened = () => puts(setLoaded(setBoard('p', SET.id), SET, EMPTY_PROGRESS, 0));

beforeEach(() => mockAsk.mockReset().mockReturnValue(false));
afterAll(() => void workspace.keepNow());

test('the answer is shown while the move before the puzzle has not been played yet', () => {
  opened();
  expect(puzzle().phase).toBe('intro');
  showMe();
  expect(puzzle()).toMatchObject({ phase: 'revealing', revealed: true, fen: FORK.fen });
});

test('a hint is for the puzzle, and the coach sees its position and not the one before it', () => {
  opened();
  mockAsk.mockImplementation(() => void expect(puzzle()).toMatchObject({ phase: 'solving', fen: FORK.fen }));
  hint();
  expect(mockAsk).toHaveBeenCalledTimes(1);
  expect(puzzle()).toMatchObject({ hints: 1, hintSquare: FORK.solution[0]!.uci.slice(0, 2) });
});

test('between two moves of the answer help is for the second one', () => {
  for (const [press, then] of [[hint, { phase: 'solving', hintSquare: FORK.solution[2]!.uci.slice(0, 2) }], [showMe, { phase: 'revealing' }]] as const) {
    opened();
    puts(move(yourTurn(workspace.onShow(), 0), FORK.solution[0]!.uci, 0));
    expect(puzzle().phase).toBe('replying');
    press();
    expect(puzzle()).toMatchObject({ ply: 2, ...then });
  }
});

test('in an opening that is played from memory it is for the move after the other side has answered', () => {
  const step = (uci: string, san: string, by: 'you' | 'opponent') => ({ uci, san, by, note: null, win: 50, popularity: null, games: 0, source: 'book' }) as LessonMove;
  const line = { id: 'vienna', name: 'Vienna', drills: 0, last_mistakes: null, moves: [step('e2e4', 'e4', 'you'), step('e7e5', 'e5', 'opponent'), step('b1c3', 'Nc3', 'you')] };
  const lesson = { id: 'l1', side: 'white', opening: { name: 'Vienna Game', eco: 'C25' }, lines: [line] } as unknown as Lesson;
  puts(move(beginDrill(lessonLoaded(lessonBoard('l', { id: 'l1' }), lesson, line), line), 'e2e4', 0));
  expect(drillOf(workspace.onShow())!.at).toBe(1);
  showMe();
  expect(drillOf(workspace.onShow())).toMatchObject({ at: 2, mistakes: 1 });
});
