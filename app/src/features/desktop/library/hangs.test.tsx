/** The pages of the library while a result of a puzzle is on its way to a server that never answers it. */
import { draw } from '../../../../dev/fake-page';

import { act, type ReactNode } from 'react';

import { submitAttempt } from '@/features/puzzle/attemptQueue';

import { visit } from '../drive/actions';
import { Lessons } from './Lessons';
import { UnderPlace } from './Page';
import { Puzzles } from './Puzzles';

const step = { id: 'forks', title: 'Forks, yours and theirs', can: 'See a fork.', minutes: 10, state: 'open', skipped: false, why: 'You had one.', progress: null, next: 0, board: null, notes: [], do: [{ kind: 'puzzles', label: '8 puzzles: Fork', done: false, start: { count: 8 } }] };
const side = { found: { count: 0, moves: [] }, missed: { count: 0, moves: [] }, to_solve: { count: 0, first: null } };
const start = { puzzle_id: 'easy', fen: '4k3/8/8/8/8/8/4P3/1K6 w - - 0 1', orientation: 'white', rating: 1200, last_move: null };
const SAYS: Record<string, unknown> = {
  path: { kind: 'path', title: 'What costs you most, first', says: '', now: 'forks', taught: [], steps: [step] },
  'training-options': { patterns: [], again: { due: 0, first: null, next_at: null, after_days: 1 } },
  'training-starts': { kinds: { queen: start }, themes: {} },
  brilliant: { rule: [], level: 'beginner', today: null, tried: 0, solved_first_try: 0, mine: side, kinds: [{ kind: 'queen', title: 'Queen sacrifice', meaning: 'The queen is given up.', count: 9 }], levels: [{ level: 'beginner', low: 0, high: 0, count: 9, kinds: { queen: 9 } }] },
  encyclopedia: { count: 0, topics: [] },
  progress: { mistakes: [], lessons: { due: [] }, puzzles: { tried: 0, first_try: 0, rate: null, enough: 20, themes: [] } },
  player: { level: { name: 'beginner' } },
  games: { games: [], total: 0 },
  walks: { walks: [] },
  lessons: { lessons: [] },
  'puzzle-sets': { sets: [] },
};

/** The first is never answered, and the queue waits for it. */
let posts = 0;
beforeEach(() => {
  jest.useFakeTimers();
  globalThis.fetch = (async (url: string, { method }: RequestInit = {}) => {
    if (method === 'POST') {
      posts += 1;
      return new Promise(() => undefined);
    }
    const says = SAYS[new URL(url, 'http://localhost').pathname.replace('/api/', '')];
    return { ok: true, status: 200, headers: new Headers({ 'X-Chess-Build': 'b' }), json: async () => says, text: async () => JSON.stringify(says) };
  }) as typeof fetch;
  // jsdom has no popovers, so a menu is always in the page here.
  Object.assign(HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined });
});
afterEach(() => jest.useRealTimers());

test.each<['lessons' | 'puzzles', ReactNode, string]>([
  ['lessons', <Lessons key="lessons" />, 'Next: forks, yours and theirs.'],
  ['puzzles', <Puzzles key="puzzles" />, 'Queen sacrifice'],
])('the page of %s is there all the same', async (name, page, words) => {
  void submitAttempt({ set_id: 'set', puzzle_id: name, result: 'solved', first_try: true, mistakes: 0, hints: 0, ms: 1000 });
  await act(() => jest.advanceTimersByTimeAsync(20));
  expect(posts).toBe(1);
  visit(name);
  const drawn = draw(<UnderPlace value={null}>{page}</UnderPlace>);
  await act(() => jest.advanceTimersByTimeAsync(20));
  expect(drawn.box.textContent).toContain(words);
  drawn.end();
});
