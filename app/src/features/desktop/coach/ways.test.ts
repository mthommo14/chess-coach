import type { BrilliantPage, GameSummary, Path, PathStep, Strength, WalkSummary } from '@/api/types';

import { freeBoard, newBoard, START_FEN } from '../store/model';
import { makeThread } from '../store/threads';
import { seenGames, waysOf, type Facts } from './ways';

const NOW = new Date('2026-12-24T03:00:00Z');
const FEN = '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1';
const NOBODY: ReadonlySet<string> = new Set();
const NOTHING: Facts = { walks: null, games: null, due: null, path: null, today: null, strength: null };

const walk = (set: Partial<WalkSummary> = {}) =>
  ({ id: 'w', title: 'The Alien Gambit', side: 'black', parts: [{ id: 'a', name: 'The idea' }, { id: 'b', name: 'If they decline' }], part: 'b', status: 'paused', board: { fen: FEN }, ...set }) as unknown as WalkSummary;
const game = (set: Partial<GameSummary> = {}) =>
  ({ id: 'g', outcome: 'lost', opponent: 'example_friend', ended_at: '2026-12-22T03:00:00Z', opening: 'Philidor Defense', analysed: true, verdict: 'One early blunder decided it. The turn came at 11.Qxd5.', board: { fen: FEN }, color: 'white', ...set }) as unknown as GameSummary;
const step = (set: Partial<PathStep> = {}) =>
  ({ id: 'forks', title: 'Two at once', why: '9 of your last 44 games had a fork you missed.', next: 1, do: [{ kind: 'walk', label: 'The lesson: Forks', done: true, start: {} }, { kind: 'puzzles', label: '8 puzzles: Fork', done: false, start: { count: 8 } }], board: null, ...set }) as unknown as PathStep;
const path = (one: PathStep, now: string | null = one.id) => ({ now, steps: [one] }) as unknown as Path;
const today = (result: 'solved' | null = null) => ({ fen: FEN, orientation: 'white', result }) as unknown as NonNullable<BrilliantPage['today']>;
const strength = (level: number | null) => ({ level }) as Strength;

const titles = (facts: Partial<Facts>, seen = NOBODY) => waysOf({ ...NOTHING, ...facts }, seen, NOW).map((way) => way?.title ?? '...');

test('somebody nothing is known of can still play', () => {
  const [only, ...rest] = waysOf(NOTHING, NOBODY, NOW);
  expect(rest).toEqual([]);
  expect(only).toMatchObject({ title: 'Play against Stockfish', says: 'Ask me anything, or move a piece.', begin: { kind: 'play' } });
});

test('what was begun comes first, then the last game, what is due, the path, and the brilliant move only when there is room', () => {
  const facts = { walks: [walk()], games: [game()], due: 4, path: path(step()), today: today(), strength: strength(4) };
  expect(titles(facts)).toEqual(['Carry on with the Alien Gambit', 'Go through my loss to example_friend', 'The 4 puzzles that come back today', 'Play against Stockfish']);
  expect(titles({ ...facts, walks: [walk({ status: 'done' })], due: 0 })).toEqual(['Go through my loss to example_friend', 'Two at once', "Today's brilliant move", 'Play against Stockfish']);
});

test('nothing is offered that is over or has a thread already', () => {
  expect(titles({ games: [game()] }, new Set(['g']))).toEqual(['Play against Stockfish']);
  expect(titles({ games: [game({ analysed: false }), game({ id: 'h', outcome: 'won' })] })[0]).toBe('Go through my win against example_friend');
  expect(titles({ today: today('solved') })).toEqual(['Play against Stockfish']);
  expect(titles({ path: path(step(), null) })).toEqual(['Play against Stockfish']);
  expect(titles({ path: path(step({ next: null })) })).toEqual(['Play against Stockfish']);
});

test('what is on show never moves: each waits until everything before it is known', () => {
  const steps: Partial<Facts>[] = [
    { walks: undefined, games: undefined, due: undefined, path: undefined, today: undefined, strength: undefined },
    { walks: null, due: 4 },
    { games: [game()], strength: strength(4) },
    { today: null },
    { path: null },
  ];
  let facts: Partial<Facts> = {};
  let before: readonly string[] = [];
  for (const step of steps) {
    facts = { ...facts, ...step };
    const now = titles(facts);
    before.forEach((title, index) => title === '...' || expect(now[index]).toBe(title));
    before = now;
  }
  expect(before).toEqual(['Go through my loss to example_friend', 'The 4 puzzles that come back today', 'Play against Stockfish']);
});

test('the sentence and the second line say what is so', () => {
  const [begun, played, due, last] = waysOf({ ...NOTHING, walks: [walk()], games: [game()], due: 14, strength: strength(4) }, NOBODY, NOW);
  expect([begun!.detail, begun!.says]).toEqual(['Part 2 of 2, If they decline', 'We stopped in the middle of the Alien Gambit.']);
  expect([played!.detail, played!.says]).toEqual(['22 December, Philidor Defense', 'You lost to example_friend on 22 December. One early blunder decided it.']);
  expect(due).toMatchObject({ title: 'The 14 puzzles that come back today', detail: 'The first 10 of them now', begin: { request: { count: 10, again: true } } });
  expect(last!.detail).toBe('Near your level, or as strong as you like');
  const [one] = waysOf({ ...NOTHING, due: 1 }, NOBODY, NOW);
  expect([one!.title, one!.detail, one!.says]).toEqual(['The puzzle that comes back today', 'It went wrong before', '1 puzzle that went wrong before comes back today.']);
  const [next] = waysOf({ ...NOTHING, path: path(step()) }, NOBODY, NOW);
  expect(next).toMatchObject({ detail: '8 puzzles: Fork', says: '9 of your last 44 games had a fork you missed.', begin: { kind: 'path', what: { kind: 'puzzles' } } });
});

test('a game counts as looked at when any thread is about it, here or on another device', () => {
  const about = newBoard('b', { kind: 'game', id: 'here', speed: 'rapid', outcome: 'won', opponent: null, endedAt: null, players: null, ready: false, moments: null, toSee: [] });
  const threads = [makeThread('t', 'blue', [freeBoard('a', { line: { start: START_FEN, moves: [], cursor: 0 } }), about])];
  const known = [{ about: { kind: 'game', id: 'there', title: '' } }, { about: null }] as never;
  expect([...seenGames({ threads, known })]).toEqual(['here', 'there']);
});
