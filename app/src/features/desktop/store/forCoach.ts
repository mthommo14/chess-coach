// The board as the coach is told about it with a message: `BoardState` in docs/api.md. Pure.
// It is the whole truth of what is on the board, on the player's own side whichever way the board is turned.
import type { BoardAnswer, BoardMove, BoardPuzzle, BoardState, WrongMove } from '@/api/types';
import { playUci, type PuzzleState } from '@/features/puzzle/puzzleMachine';

import { drillTurn, type Drill } from '../drill';
import { lineFrom, shownFen } from './line';
import { START_FEN, type Line, type Tab } from './model';
import { drillOf, sessionOf } from './subjects';

const told = (moves: Line['moves']): BoardMove[] => moves.map(({ uci, san, by }) => ({ uci, san, by }));

function puzzleStatus(puzzle: PuzzleState | null): BoardPuzzle['status'] {
  if (!puzzle) return 'summary';
  if (puzzle.phase === 'solved' || puzzle.phase === 'failed' || puzzle.phase === 'skipped') return puzzle.phase;
  return puzzle.phase === 'revealing' ? 'failed' : 'solving';
}

/** The first wrong try at each move of a drill, with the position it was tried in. */
function slipsOf(drill: Drill): WrongMove[] {
  const { moves } = lineFrom(START_FEN, drill.line.moves, 'lesson');
  return Object.entries(drill.slips).flatMap(([index, uci]) => {
    const fen = Number(index) === 0 ? START_FEN : moves[Number(index) - 1]?.fen;
    const tried = uci && fen ? playUci(fen, uci) : null;
    return tried ? [{ fen: fen!, uci: uci!, san: tried.san }] : [];
  });
}

export function boardForCoach(tab: Tab, answer: BoardAnswer | null = null): BoardState {
  const { subject, show, trial, line } = tab;
  const base = { event_id: null, puzzle: null, game: null, lesson: null, orientation: tab.side, fen: shownFen(tab), answer };
  const game = subject.kind === 'game' ? { game_id: subject.id, ply: trial?.retryOf ? trial.retryOf - 1 : line.cursor } : null;

  // A layer says where it began and what was played from there.
  const layer = show
    ? { start_fen: show.start, moves: show.steps.slice(0, show.at).map(({ uci, san }): BoardMove => ({ uci, san, by: 'coach' })) }
    : trial
      ? { start_fen: trial.line.start, moves: told(trial.line.moves) }
      : null;
  if (show?.event) return { ...base, mode: show.steps.length > 0 ? 'line' : 'position', event_id: show.event, ...layer! };
  if (trial?.find) return { ...base, mode: 'find_move', event_id: trial.find.id, ...layer! };

  const session = sessionOf(tab);
  if (session) {
    const { puzzle } = session;
    return {
      ...base,
      mode: 'puzzle',
      puzzle: {
        set_id: session.set.id,
        puzzle_id: puzzle?.puzzle.id ?? null,
        index: session.index,
        status: puzzleStatus(puzzle),
        wrong_moves: puzzle?.wrongMoves ?? [],
        hints: puzzle?.hints ?? 0,
        revealed: puzzle?.revealed ?? false,
      },
      ...(layer ?? { start_fen: line.start, moves: told(line.moves) }),
    };
  }
  if (subject.kind === 'lesson' && subject.branch) {
    const drill = drillOf(tab);
    return {
      ...base,
      mode: 'lesson',
      lesson: {
        lesson_id: subject.id,
        line_id: subject.branch,
        part: drill ? 'drill' : 'learn',
        finished: drill !== null && drillTurn(drill) === 'done',
        wrong_moves: drill ? slipsOf(drill) : [],
      },
      // The coach can read the line, so while it is being learnt only moves off it are sent.
      ...(layer ?? (drill ? { start_fen: line.start, moves: told(line.moves) } : { start_fen: base.fen, moves: [] })),
    };
  }
  // A game of the player's own is named, with the position on the board as the start.
  if (game) return { ...base, mode: 'free', game, ...(layer ?? { start_fen: base.fen, moves: [] }) };
  return { ...base, mode: 'free', ...(layer ?? { start_fen: line.start, moves: told(line.moves) }) };
}
