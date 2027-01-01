/** Under the board of a page that is about one thing: what to do there, and nothing that the page has said already. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act, type ReactNode } from 'react';

import type { Path, PlayerSite, ProgressMistake, ProgressReport } from '@/api/types';

import { lookAt, visit } from '../drive/actions';
import { provide } from '../resource';
import { START_FEN } from '../store/model';
import { positionBoard } from '../store/play';
import { workspace } from '../store/workspace';
import { OneStep } from './lessons/Steps';
import { UnderPlace } from './Page';
import { OneMistake } from './progress/OneMistake';
import { NewSet } from './puzzles/NewSet';
import { You } from './You';

let drawn: Drawn;
let under: HTMLElement;
beforeEach(() => {
  jest.useFakeTimers();
  globalThis.fetch = () => new Promise(() => undefined);
  under = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  drawn.end();
  under.remove();
  jest.useRealTimers();
});

const show = (page: ReactNode) => act(async () => void (drawn = draw(<UnderPlace value={under}>{page}</UnderPlace>)));
const buttons = (place: HTMLElement) => [...place.querySelectorAll('button')].map((one) => one.textContent);

test('one mistake asks on the board for a better move, and is worked on from there', async () => {
  const mistake = { pattern: 'fork', title: 'Missed a fork', meaning: 'You played something else.', newest: null, board: null, games: 3, count: 4, share_of_loss: 0.2, often: [] } as unknown as ProgressMistake;
  const report = { analysed_games: 40, time_class: 'rapid', mistakes: [mistake], over_time: { blocks: [] } } as unknown as ProgressReport;
  const onMistake = jest.fn();
  provide('games:newest', { games: [] });
  doing(() => visit('progress', 'fork'));
  await show(<OneMistake mistake={mistake} report={report} site={null as PlayerSite | null} practice={{ making: null, error: null, onMistake, onIdea: jest.fn() }} />);
  expect(under.textContent).toBe('Missed a forkYou played something else.Work on it');
  doing(() => lookAt([positionBoard('b', START_FEN, { caption: { left: 'White to play', right: 'Against Alex, move 8', under: 'What would you play here instead?' } })]));
  expect(under.textContent).toBe('White to playAgainst Alex, move 8. What would you play here instead?Work on it');
  doing(() => under.querySelector('button')!.click());
  expect(onMistake).toHaveBeenCalledTimes(1);
});

test('each game in which a mistake happened says its day, and no more of it than is known', async () => {
  jest.setSystemTime(new Date('2026-12-24T04:00:00Z'));
  const mistake = { pattern: 'fork', title: 'Missed a fork', meaning: 'You played something else.', newest: null, board: null, games: 4, count: 4, share_of_loss: 0.2, often: [] } as unknown as ProgressMistake;
  const report = { analysed_games: 40, time_class: 'rapid', mistakes: [mistake], over_time: { blocks: [] } } as unknown as ProgressReport;
  const game = (ended_at: string, dated: string | null = null) => ({ id: ended_at, ended_at, dated, outcome: 'lost', opponent: 'Sam', players: null, opening: null, verdict: null, board: null, patterns: ['fork'] });
  provide('games:newest', { games: [game('2026-12-23T04:00:00Z'), game('2025-12-24T04:00:00Z'), game('2025-03-01T12:00:00Z', '2025-03'), game('2025-01-01T12:00:00Z', '2025')] });
  doing(() => visit('progress', 'fork'));
  await show(<OneMistake mistake={mistake} report={report} site={null} practice={{ making: null, error: null, onMistake: jest.fn(), onIdea: jest.fn() }} />);
  expect([...drawn.box.querySelectorAll('[aria-label="Where it happened"] .end')].map((one) => one.textContent)).toEqual(['Yesterday', '24 Dec 2025', 'Mar 2025', '2025']);
});

test('the board beside the page about the player leads to its looks, and there it shows them all', async () => {
  provide('player', { id: 'main', site: null, username: '', name: 'Alex', time_class: 'rapid', added_here: false, level: { name: 'club', source: 'player', rating: null, by_rating: null }, rating: null, games: 0, analysed_games: 0, fetched_at: null, saved: {}, job: null });
  provide('kept', { plan: null, notes: [] });
  doing(() => visit('you', null));
  await show(<You />);
  expect(under.textContent).toBe('Your boardChange how it looks');
  expect(workspace.get().look?.boards[0]?.drawn).toBeNull();
  await act(async () => under.querySelector('button')!.click());
  expect(workspace.get().at).toBe('looks');
  expect(under.textContent).toBe('Your boardEvery change shows here at once.');
  expect(workspace.get().look?.boards[0]?.drawn?.strokes).toHaveLength(1);
});

test('a set that is not made yet has its first puzzle on the board, and the pieces at rest where only the server knows it', async () => {
  const start = { puzzle_id: 'lichess:f', fen: '4k3/8/8/8/8/8/4P3/4K3 b - - 0 1', orientation: 'black', rating: 1200, last_move: null };
  provide('starts:', { kinds: {}, themes: { fork: start } });
  provide('sets:training', { patterns: [], again: { due: 0, first: null, next_at: null, after_days: 1 } });
  provide('brilliant', { kinds: [] });
  provide('progress', { mistakes: [] });
  doing(() => visit('puzzles', 'new'));
  await show(<NewSet />);
  const onBoard = () => workspace.get().look?.boards[0]?.line.start;
  expect(under.textContent).toBe('Black to moveThe set begins with this one.');
  expect(onBoard()).toBe(start.fen);
  await act(async () => [...drawn.box.querySelectorAll('button')].find((one) => one.textContent === 'My games')!.click());
  expect(under.textContent).toBe('The puzzles come hereThe first one, as soon as the set is made.');
  expect(onBoard()).toBe(START_FEN);
});

test('a step says under the board what its button begins, and its own name only over the page', async () => {
  const step = { id: 'forks', title: 'Forks, yours and theirs', can: 'See a fork.', minutes: 10, state: 'open', skipped: false, why: 'Nine games had one.', progress: null, next: 0, board: { fen: START_FEN, orientation: 'white', last_move: null }, notes: [], do: [{ kind: 'puzzles', label: '8 puzzles: Fork', done: false, start: { count: 8 } }] };
  provide('encyclopedia', { topics: [] });
  provide('path', { kind: 'path', title: 'First', says: '', now: 'forks', taught: [], steps: [step] } as unknown as Path);
  doing(() => visit('lessons', 'step:forks'));
  await show(<OneStep id="forks" />);
  expect(drawn.box.querySelector('h1')?.textContent).toBe('Forks, yours and theirs');
  expect(under.querySelector('h2')?.textContent).toBe('8 puzzles: Fork');
  expect(under.textContent).not.toContain('See a fork.');
  expect(buttons(under)).toEqual(['Start the puzzles', 'Skip this']);
});
