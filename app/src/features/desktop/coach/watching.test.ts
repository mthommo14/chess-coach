import type { PuzzleSet } from '@/api/types';
import { sessionAt } from '@/features/puzzle/session';

import { freeBoard, newBoard, START_FEN, type Board } from '../store/model';
import { actOnPuzzle, playOn } from '../store/subjects';
import { foundSince, watchedAt } from './watching';

const puzzle = (id: string) => ({ id, kind: 'tactic', fen: START_FEN, orientation: 'white', lead_in: null, fen_before_lead_in: null, solution: [{ uci: 'e2e4', san: 'e4' }], acceptable: [], refutation: [], explanation: '' });
const set = { id: 's', puzzles: [puzzle('a'), puzzle('b')] } as unknown as PuzzleSet;
const at = (index: number): Board => newBoard('b', { kind: 'puzzles', id: 's', title: null, count: 2, done: 0, resume: null, waits: null, session: sessionAt({ set, progress: { version: 1, results: {} } as never }, index, 0) });
const act = (board: Board, action: Parameters<typeof actOnPuzzle>[1]) => actOnPuzzle(board, action);

test('there is something new to look at after each try, at the end of a puzzle and at the end of the set', () => {
  const fresh = act(at(0), { type: 'lead_in_played', now: 0 });
  const missed = act(fresh, { type: 'move', uci: 'a2a3', now: 1 });
  const again = act(missed, { type: 'move', uci: 'h2h3', now: 2 });
  const solved = act(again, { type: 'move', uci: 'e2e4', now: 3 });
  const seen = [fresh, missed, again, solved, at(1), at(2)].map(watchedAt);
  expect(new Set(seen).size).toBe(seen.length);
  expect(seen[3]).toBe('s a solved');
  expect(seen[5]).toBe('s over');
});

test('help that was offered stays after a wrong move and goes with a right one', () => {
  expect(foundSince('s a 0 0', 's a 0 1')).toBe(false);
  expect(foundSince('s a 0 1', 's a 2 1')).toBe(true);
  expect(foundSince('s a 0 1', 's a solved')).toBe(true);
  expect(foundSince('s a 0 1', 's b 0 0')).toBe(true);
});

test('practice without an end has no end to speak about', () => {
  const endless = { ...set, endless: true } as PuzzleSet;
  const waits = newBoard('b', { kind: 'puzzles', id: 's', title: null, count: 0, done: 0, resume: null, waits: null, session: sessionAt({ set: endless, progress: { version: 1, results: {} } as never }, 2, 0) });
  expect(watchedAt(waits)).toBeNull();
});

test('a hint or a drawn arrow is nothing to ask about, and neither is a puzzle that was passed over', () => {
  const fresh = act(at(0), { type: 'lead_in_played', now: 0 });
  expect(watchedAt(act(fresh, { type: 'hint' }))).toBe(watchedAt(fresh));
  expect(watchedAt(act(fresh, { type: 'skip', now: 1 }))).toBeNull();
  expect(watchedAt(freeBoard('b'))).toBeNull();
  // While a move is looked at, or the player is asked how to go on, and in the game that goes on from there.
  const good = act(act(fresh, { type: 'move', uci: 'd2d4', now: 1, weigh: true }), { type: 'weighed', chances: { before: 50, best: 60, after: 50 }, now: 2 });
  expect(watchedAt(good)).toBeNull();
  const kept = act(good, { type: 'keep', now: 3 });
  expect(watchedAt(kept)).toBe('s a good');
  expect(watchedAt(playOn(kept, 'g'))).toBeNull();
});
