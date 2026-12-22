// Walks every fixture puzzle with chess.js and proves each lead-in, solution move,
// acceptable move, played move and refutation move is legal, and that the puzzle
// fields agree with the contract's rules.
import { Chess } from 'chess.js';

import type { Move, Puzzle } from '../src/api/types';

import puzzlesJson from './fixtures/puzzles.json';

const puzzles = puzzlesJson as unknown as Puzzle[];

/** Plays a contract move, checking the SAN matches what chess.js says for that UCI. */
function playUci(chess: Chess, move: Move) {
  const played = chess.move({
    from: move.uci.slice(0, 2),
    to: move.uci.slice(2, 4),
    ...(move.uci.length > 4 ? { promotion: move.uci[4] } : {}),
  });
  expect(played.san).toBe(move.san);
  return played;
}

describe.each(puzzles.map((puzzle) => [puzzle.id, puzzle] as const))('fixture %s', (_id, puzzle) => {
  it('has a lead-in that is legal from fen_before_lead_in and produces fen', () => {
    expect(puzzle.lead_in).not.toBeNull();
    const chess = new Chess(puzzle.fen_before_lead_in!);
    playUci(chess, puzzle.lead_in!);
    expect(chess.fen()).toBe(puzzle.fen);
  });

  it('has the solver to move, matching orientation', () => {
    const chess = new Chess(puzzle.fen);
    expect(chess.turn()).toBe(puzzle.orientation === 'white' ? 'w' : 'b');
  });

  it('follows the rules for its kind, with every move legal', () => {
    if (puzzle.kind === 'tactic') {
      expect(puzzle.solution.length % 2).toBe(1);
      expect(puzzle.acceptable).toEqual([]);
      const chess = new Chess(puzzle.fen);
      for (const move of puzzle.solution) playUci(chess, move);
    } else {
      expect(puzzle.solution).toEqual([]);
      expect(puzzle.acceptable.length).toBeGreaterThan(1);
      const wins = puzzle.acceptable.map((move) => move.win);
      expect([...wins].sort((a, b) => b - a)).toEqual(wins);
      for (const move of puzzle.acceptable) {
        const chess = new Chess(puzzle.fen);
        playUci(chess, move);
        expect(move.win).toBeGreaterThanOrEqual(0);
        expect(move.win).toBeLessThanOrEqual(100);
      }
    }
  });

  it('has a legal played move and refutation where the flavour needs them', () => {
    if (puzzle.flavour === 'library' || puzzle.flavour === 'refute_mine') {
      expect(puzzle.played).toBeNull();
    } else {
      expect(puzzle.played).not.toBeNull();
      const chess = new Chess(puzzle.fen);
      playUci(chess, puzzle.played!);
      for (const move of puzzle.refutation) playUci(chess, move);
    }
    if (puzzle.kind === 'safe_move') expect(puzzle.refutation.length).toBeGreaterThan(0);
    else expect(puzzle.refutation).toEqual([]);
  });

  it('has source, rating and game fields that match its flavour', () => {
    if (puzzle.source === 'lichess') {
      expect(puzzle.flavour).toBe('library');
      expect(puzzle.id).toMatch(/^lichess:\w+$/);
      expect(puzzle.rating).toEqual(expect.any(Number));
      expect(puzzle.game).toBeNull();
    } else {
      expect(puzzle.flavour).not.toBe('library');
      expect(puzzle.id).toMatch(new RegExp(`^mine:${puzzle.game!.id}:\\d+:${puzzle.flavour}$`));
      expect(puzzle.rating).toBeNull();
    }
  });
});

describe('the fixture set as a whole', () => {
  const has = (predicate: (puzzle: Puzzle) => boolean) => puzzles.some(predicate);
  const endsInMate = (puzzle: Puzzle) => {
    if (puzzle.kind !== 'tactic') return false;
    const chess = new Chess(puzzle.fen);
    for (const move of puzzle.solution) playUci(chess, move);
    return chess.isCheckmate();
  };

  it('covers every case the brief asks for', () => {
    expect(has((p) => p.flavour === 'missed_chance')).toBe(true);
    expect(has((p) => p.flavour === 'refute_mine')).toBe(true);
    expect(has((p) => p.flavour === 'safe_move')).toBe(true);
    expect(has((p) => p.flavour === 'library')).toBe(true);
    expect(has((p) => p.kind === 'tactic' && p.solution.length >= 3)).toBe(true);
    expect(has(endsInMate)).toBe(true);
    expect(has((p) => p.solution.some((move) => move.uci.length === 5))).toBe(true);
    expect(has((p) => p.orientation === 'black')).toBe(true);
    expect(has((p) => p.kind === 'safe_move' && p.acceptable.length >= 3)).toBe(true);
  });

  it('has unique ids', () => {
    expect(new Set(puzzles.map((puzzle) => puzzle.id)).size).toBe(puzzles.length);
  });
});
