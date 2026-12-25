import type { Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../../dev/fixtures/puzzles.json';

import type { Choices } from '../../store/model';
import { sessionOf } from '../../store/subjects';
import { workspace } from '../../store/workspace';
import { openPuzzleOf } from './sights';

const SET = { id: 's1', title: 'My games', count: 2, attempted: 0, puzzles: (fixtures as unknown as Puzzle[]).slice(0, 2) } as unknown as PuzzleSet;

afterAll(() => workspace.keepNow());

test('what the coach offered about one puzzle is gone when another is opened from the page, and stays with its own', () => {
  openPuzzleOf(SET, EMPTY_PROGRESS, 0);
  const choices: Choices = { prompt: null, options: [{ label: 'Why does it work?', message: 'Why does it work?', detail: null, start: null }], at: workspace.onShow().id };
  workspace.changeThread((thread) => ({ ...thread, choices }));

  openPuzzleOf(SET, EMPTY_PROGRESS, 0);
  expect(workspace.active().choices).toEqual(choices);

  openPuzzleOf(SET, EMPTY_PROGRESS, 1);
  expect(sessionOf(workspace.onShow())?.index).toBe(1);
  expect(workspace.active().choices).toBeNull();
});
