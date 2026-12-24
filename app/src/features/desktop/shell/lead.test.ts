import type { EncyclopediaFound, GameSummary, LessonSummary, PuzzleSetSummary } from '@/api/types';

import type { Goal } from './find';
import { lead, type Ways } from './lead';

const opening: EncyclopediaFound['openings'][number] = { name: 'Vienna Game: Vienna Gambit', eco: 'C29', moves: [{ uci: 'e2e4', san: 'e4' }] };
const game = { id: 'g1' } as GameSummary;
const set = { id: 's1' } as PuzzleSetSummary;
const lesson = { id: 'l1' } as LessonSummary;

/** What was called, with what. */
function called(goal: Goal): unknown[] {
  const calls: unknown[] = [];
  const ways = new Proxy({} as Ways, { get: (_, name) => (...given: unknown[]) => void calls.push([name, ...given]) });
  lead(goal, ways);
  return calls;
}

test.each<[Goal, unknown[]]>([
  [{ do: 'new' }, ['newThread']],
  [{ do: 'turn' }, ['flip']],
  [{ do: 'paste' }, ['paste']],
  [{ do: 'begin' }, ['newGame']],
  [{ do: 'setup' }, ['setUp']],
  [{ do: 'refresh' }, ['refresh']],
  [{ do: 'two' }, ['newGameForTwo']],
  [{ do: 'against', color: 'black' }, ['against', 'black']],
  [{ do: 'copyGame' }, ['copyGame']],
  [{ do: 'copyPosition' }, ['copyPosition']],
  [{ do: 'picture' }, ['savePicture']],
  [{ do: 'keys' }, ['keys']],
  [{ do: 'theme', theme: 'dark' }, ['theme', 'dark']],
  [{ do: 'sounds', on: false }, ['sounds', false]],
  [{ do: 'practise', theme: 'fork' }, ['practise', 'fork']],
  [{ do: 'visit', view: 'puzzles' }, ['visit', 'puzzles']],
  [{ do: 'thread', id: 't1' }, ['openThread', 't1']],
  [{ do: 'teach', opening }, ['teach', 'Vienna Game: Vienna Gambit', 'Vienna Gambit']],
  [{ do: 'play', opening }, ['play', opening.moves, 'Vienna Gambit']],
  [{ do: 'ask', words: 'why?' }, ['ask', 'why?']],
  [{ do: 'game', game }, ['openGame', game]],
  [{ do: 'set', set }, ['openSet', set]],
  [{ do: 'lesson', lesson }, ['openLesson', lesson]],
  [{ do: 'walk', id: 'w1', title: 'The rook' }, ['openWalk', 'w1', 'The rook']],
  [{ do: 'note', id: 'endgames/lucena' }, ['visit', 'encyclopedia', 'endgames/lucena']],
])('%j leads to one place', (goal, call) => {
  expect(called(goal)).toEqual([call]);
});
