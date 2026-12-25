import type { BrilliantPage, GameSummary, Path, PathStep, Strength, WalkSummary } from '@/api/types';

import { freeBoard, newBoard, START_FEN } from '../store/model';
import { makeThread } from '../store/threads';
import type { Stopped } from './stopped';
import { openingOf, seenIn, waysOf, type Facts, type Seen } from './ways';

const NOW = new Date('2026-12-24T03:00:00Z');
const FEN = '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1';
const NOBODY: Seen = { games: new Set(), walks: new Set() };
const NOTHING: Facts = { walks: null, games: null, due: null, path: null, today: null, strength: null };
const LOSS = 'You lost to example_friend on 22 December';

const walk = (set: Partial<WalkSummary> = {}) =>
  ({ id: 'w', title: 'The Alien Gambit', side: 'black', parts: [{ id: 'a', name: 'The idea' }, { id: 'b', name: 'If they decline' }], part: 'b', status: 'paused', board: { fen: FEN }, ...set }) as unknown as WalkSummary;
const game = (set: Partial<GameSummary> = {}) =>
  ({ id: 'g', yours: true, outcome: 'lost', opponent: 'example_friend', ended_at: '2026-12-22T03:00:00Z', opening: 'Philidor Defense', analysed: true, verdict: 'One early blunder decided it. The turn came at 11.Qxd5.', board: { fen: FEN }, color: 'white', ...set }) as unknown as GameSummary;
const step = (set: Partial<PathStep> = {}) =>
  ({ id: 'forks', title: 'Two at once', why: '9 of your last 44 games had a fork you missed.', next: 1, do: [{ kind: 'walk', label: 'The lesson: Forks', done: true, start: {} }, { kind: 'puzzles', label: '8 puzzles: Fork', done: false, start: { count: 8 } }], board: null, ...set }) as unknown as PathStep;
const path = (one: PathStep, now: string | null = one.id) => ({ now, steps: [one] }) as unknown as Path;
const today = (result: 'solved' | null = null) => ({ fen: FEN, orientation: 'white', result }) as unknown as NonNullable<BrilliantPage['today']>;
const strength = (level: number | null) => ({ level }) as Strength;

const titles = (facts: Partial<Facts>, seen = NOBODY) => waysOf({ ...NOTHING, ...facts }, seen, NOW).map((way) => way?.title ?? '...');

test('somebody nothing is known of can still play', () => {
  const [only, ...rest] = waysOf(NOTHING, NOBODY, NOW);
  expect(rest).toEqual([]);
  expect(only).toMatchObject({ title: 'Play against Stockfish', lead: 'The board is yours', says: 'Move a piece, or ask me anything.', begin: { kind: 'play' } });
});

test('whoever has done nothing yet has the board first, and the path after it', () => {
  const nothing: Partial<Facts> = { walks: [], games: [], due: 0, path: path(step()), today: today(), strength: strength(4) };
  expect(titles(nothing)).toEqual(['Play against Stockfish', 'Two at once', "Today's brilliant move"]);
  expect(titles({ ...nothing, games: [game({ analysed: false })] })[0]).toBe('Two at once');
  expect(titles({ ...nothing, due: 2 })[0]).toBe('Two puzzles come back today');
  // Until all of that is known there is no saying who it is.
  expect(titles({ ...nothing, due: undefined })[0]).toBe('...');
});

test('what was begun comes first, then the last game, what is due, the path, and the brilliant move only when there is room', () => {
  const facts = { walks: [walk()], games: [game()], due: 4, path: path(step()), today: today(), strength: strength(4) };
  expect(titles(facts)).toEqual(['Carry on with the Alien Gambit', LOSS, 'Four puzzles come back today', 'Play against Stockfish']);
  expect(titles({ ...facts, walks: [walk({ status: 'done' })], due: 0 })).toEqual([LOSS, 'Two at once', "Today's brilliant move", 'Play against Stockfish']);
});

test('nothing is offered that is over, has a thread already, or was played by others', () => {
  expect(titles({ games: [game()], walks: [walk()] }, { games: new Set(['g']), walks: new Set(['w']) })).toEqual(['Play against Stockfish']);
  expect(titles({ games: [game({ analysed: false }), game({ id: 'h', outcome: 'won' })] })[0]).toBe('You beat example_friend on 22 December');
  expect(titles({ games: [game({ yours: false })] })).toEqual(['Play against Stockfish']);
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
  expect(before).toEqual([LOSS, 'Four puzzles come back today', 'Play against Stockfish']);
});

test('what is said of each is so', () => {
  const [begun, played, due, last] = waysOf({ ...NOTHING, walks: [walk()], games: [game()], due: 14, strength: strength(4) }, NOBODY, NOW);
  expect([begun!.detail, begun!.lead, begun!.says]).toEqual(['Part 2 of 2, If they decline', 'We are in the middle of a lesson', 'The Alien Gambit. Part 2 of 2, If they decline.']);
  expect([played!.detail, played!.lead, played!.says]).toEqual(['One early blunder decided it.', LOSS, 'One early blunder decided it.']);
  expect(due).toMatchObject({ title: '14 puzzles come back today', detail: 'The first 10 of them now', act: 'Solve 10 puzzles', begin: { request: { count: 10, again: true } } });
  expect(last!.detail).toBe('Near your level, or as strong as you like');
  const [one] = waysOf({ ...NOTHING, due: 1 }, NOBODY, NOW);
  expect([one!.title, one!.detail, one!.act]).toEqual(['One puzzle comes back today', 'It went wrong before', 'Solve it']);
  const [next] = waysOf({ ...NOTHING, path: path(step()) }, NOBODY, NOW);
  expect(next).toMatchObject({ detail: '8 puzzles: Fork', says: '9 of your last 44 games had a fork you missed.', begin: { kind: 'path', what: { kind: 'puzzles' } } });
});

test('a game counts as looked at when any thread is about it, here or on another device', () => {
  const about = newBoard('b', { kind: 'game', id: 'here', outcome: 'won', opponent: null, endedAt: null, players: null, ready: false, moments: null, toSee: [] });
  const threads = [makeThread('t', 'blue', [freeBoard('a', { line: { start: START_FEN, moves: [], cursor: 0 } }), about])];
  const known = [{ about: { kind: 'game', id: 'there', title: '' } }, { about: null }] as never;
  expect([...seenIn({ threads, known }).games]).toEqual(['here', 'there']);
});

test('the page leads with what was used last, and without that with the most pressing thing to do', () => {
  const stopped = (thread: string): Stopped => ({ thread, lead: `${thread} waits`, says: '', title: thread, detail: '', fen: FEN, flip: false, color: 'teal' });
  const ways = waysOf({ ...NOTHING, due: 4 }, NOBODY, NOW);
  const begun = openingOf(['a', 'b', 'c', 'd'].map(stopped), ways);
  expect([begun.first?.lead, begun.open.map(({ title }) => title), begun.today]).toEqual(['a waits', ['b', 'c'], ways]);
  expect(begun.first).toMatchObject({ act: 'Go on', color: 'teal', begin: { kind: 'thread', id: 'a' } });
  const fresh = openingOf([], ways);
  expect([fresh.first?.lead, fresh.open, fresh.today.map((way) => way?.title)]).toEqual(['Four puzzles come back today', [], ['Play against Stockfish']]);
});
