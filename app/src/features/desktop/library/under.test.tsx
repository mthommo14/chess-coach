/** Under the board of a page that is about one thing: what to do there, and nothing that the page has said already. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act, type ReactNode } from 'react';

import type { GameReview, GameSummary, Path, PlayerSite, ProgressMistake, ProgressReport } from '@/api/types';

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

test.each([
  ['one that no move turned', null, 'No one move turned this game. Here is where it ended.', 4],
  ['one that turned', 2, 'This is where the game turned.', 2],
])('under a game with that mistake, %s, is said what the board shows', async (_, turned, said, cursor) => {
  const mistake = { pattern: 'quiet_mistake', title: 'Slipped in the middlegame', meaning: 'A costly mistake.', newest: null, board: null, games: 1, count: 1, share_of_loss: 0.2, often: [] } as unknown as ProgressMistake;
  const report = { analysed_games: 40, time_class: 'rapid', mistakes: [mistake], over_time: { blocks: [] } } as unknown as ProgressReport;
  const moves = [['e2e4', 'e4'], ['e7e5', 'e5'], ['g1f3', 'Nf3'], ['b8c6', 'Nc6']].map(([uci, san], index) => ({ ply: index + 1, uci, san, win: 50, eval_cp: 30, label: 'Best', mark: null, stop: false }));
  // The slip itself is none of the moments of the game: the one there is is a move of the other side.
  const review = { id: 'g9', opponent: 'example_friend', color: 'white', outcome: 'won', ended_at: '2026-12-19T10:00:00Z', analysed: true, start_fen: START_FEN, line: [], moves, moments: [{ ply: 2, by: 'opponent', pattern: null }], report: { turning_ply: turned } } as unknown as GameReview;
  const game = { id: 'g9', opponent: 'example_friend', outcome: 'won', ended_at: '2026-12-19T10:00:00Z', patterns: ['quiet_mistake'], yours: true, players: null, opening: null, verdict: 'Never in trouble.', board: null } as unknown as GameSummary;
  provide('games:newest', { games: [game] });
  provide('game:g9', review);
  doing(() => visit('progress', 'quiet_mistake'));
  await show(<OneMistake mistake={mistake} report={report} site={null as PlayerSite | null} practice={{ making: null, error: null, onMistake: jest.fn(), onIdea: jest.fn() }} />);
  await act(async () => drawn.box.querySelector<HTMLElement>('[data-stop] button, button[data-stop]')!.focus());
  await act(async () => void jest.advanceTimersByTime(1000));
  expect(workspace.get().look?.boards[0]?.line.cursor).toBe(cursor);
  expect(under.textContent).toContain(said);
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
