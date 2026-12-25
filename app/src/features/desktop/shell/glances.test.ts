import type { AiGamesPage, BrilliantPage, Encyclopedia, GamesPage, Path, ProgressReport, PuzzleSetSummary, TrainingOptions, WalkSummary } from '@/api/types';

import { START_FEN } from '../store/model';
import { glanceAt, noteOf, type Known } from './glances';
import type { Goes } from './places';

const NOW = new Date('2026-12-24T04:00:00Z');
const FEN = '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1';
const board = (orientation: 'white' | 'black' = 'white') => ({ fen: FEN, orientation, last_move: null });
const at = (goes: Goes, known: Known = {}) => glanceAt(goes, known, NOW);

const games = (total: number) => ({ total, games: total > 0 ? [{ board: board('black'), ended_at: '2026-12-23T03:00:00Z' }] : [] }) as unknown as GamesPage;
const training = (due: number) => ({ again: { due, first: due > 0 ? { fen: FEN, orientation: 'black' } : null } }) as TrainingOptions;
const brilliant = (result: string | null) => ({ today: { fen: FEN, orientation: 'white', result } }) as BrilliantPage;

test('what is not known yet is not made up', () => {
  for (const goes of ['games', 'puzzles', 'lessons', 'encyclopedia', 'progress', 'ai'] as const) expect(at(goes)).toEqual({ fen: START_FEN, flip: false, says: null });
  // One of the two answers is no reason to say that there is nothing.
  expect(at('puzzles', { training: training(0) }).says).toBeNull();
});

test('the last game stands at its turning point, from the side of the player', () => {
  expect(at('games', { games: games(3665) })).toEqual({ fen: FEN, flip: true, says: '3,665 games, the last one yesterday' });
  expect(at('games', { games: games(1) }).says).toBe('One game, played yesterday');
  expect(at('games', { games: games(0) })).toMatchObject({ fen: START_FEN, says: 'Your games come here, and any other that you paste' });
});

test('of the puzzles, what is due comes first, then what was begun, then the one of the day', () => {
  const sets = [{ title: 'Forks', attempted: 0, count: 10 }, { title: 'Pins', attempted: 4, count: 10, first_fen: FEN, orientation: 'black' }] as PuzzleSetSummary[];
  expect(at('puzzles', { training: training(3), sets, brilliant: brilliant(null) })).toEqual({ fen: FEN, flip: true, says: 'Three puzzles that went wrong come back today' });
  expect(at('puzzles', { training: training(1) }).says).toBe('One puzzle that went wrong comes back today');
  expect(at('puzzles', { training: training(0), sets, brilliant: brilliant(null) }).says).toBe('Pins: 4 of 10 done');
  expect(at('puzzles', { training: training(0), sets: [], brilliant: brilliant(null) }).says).toBe('A brilliant move to find today');
  expect(at('puzzles', { training: training(0), sets: [], brilliant: brilliant('solved') }).says).toBe('You found the brilliant move of today');
  expect(at('puzzles', { training: training(0), sets: [], brilliant: brilliant('good') }).says).toBe('You found a good move, and not yet the brilliant one');
});

test('a lesson that was begun goes before the next step', () => {
  const path = { now: 'b', steps: [{ id: 'a' }, { id: 'b', title: 'Nothing left loose', minutes: 15, board: board() }] } as unknown as Path;
  const walks = [{ status: 'done', title: 'The Italian Game' }, { status: 'open', title: 'The Vienna Game', board: board() }] as unknown as WalkSummary[];
  expect(at('lessons', { path, walks }).says).toBe('Go on with the Vienna Game');
  expect(at('lessons', { path, walks: walks.slice(0, 1) }).says).toBe('Next: Nothing left loose, about 15 minutes');
  expect(at('lessons', { path: { ...path, now: null } }).says).toBe('You have been through all of the steps');
});

const book = (count: number) => ({ count, topics: [{ notes: Array.from({ length: count }, (_, index) => ({ title: `Note ${index}`, board: board() })) }] }) as unknown as Encyclopedia;

test('the encyclopedia has one note for each day, the same all day long, and goes through all of them', () => {
  const on = (day: number, hour = 3) => noteOf(book(40), new Date(Date.UTC(2026, 0, day, hour)))!.title;
  expect(on(5, 3)).toBe(on(5, 5));
  expect(new Set(Array.from({ length: 40 }, (_, day) => on(day + 1))).size).toBe(40);
  expect(at('encyclopedia', { encyclopedia: book(1) }).says).toBe('1 note. Today: Note 0');
  expect(at('encyclopedia', { encyclopedia: { count: 0, topics: [] } })).toMatchObject({ fen: START_FEN, says: '0 notes' });
});

test('progress says what costs most once there is enough to say it', () => {
  const progress = (seen: number, mistakes: unknown[] = [{ title: 'Missed a fork', board: board() }]) => ({ analysed_games: seen, games_needed: 20, mistakes }) as unknown as ProgressReport;
  expect(at('progress', { progress: progress(44) }).says).toBe('Costs you most: missed a fork');
  expect(at('progress', { progress: progress(4) }).says).toBe('4 games looked at so far');
  expect(at('progress', { progress: progress(0, []) }).says).toBe('What costs you points, once your games were looked at');
});

test('a game between two of them that goes on now is shown before the last one', () => {
  const game = (id: string, white: string) => ({ id, white: { name: white }, black: { name: 'Stockfish' }, board: board() });
  const ai = (running: string | null, ...games: unknown[]) => ({ games, running }) as unknown as AiGamesPage;
  expect(at('ai', { ai: ai('b', game('a', 'One'), game('b', 'Two')) }).says).toBe('Two plays Stockfish now');
  expect(at('ai', { ai: ai(null, game('a', 'One'), game('b', 'Two')) }).says).toBe('2 games. Last: One against Stockfish');
  expect(at('ai', { ai: ai(null) }).says).toBe('Let two of them play, and watch');
});
