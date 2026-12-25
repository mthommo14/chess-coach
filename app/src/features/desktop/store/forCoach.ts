// The board as the coach is told about it with a message: `BoardState` in docs/api.md. Pure.
// It is the whole truth of what is on the board, on the player's own side whichever way the board is turned.
import type { BoardAnswer, BoardMove, BoardPuzzle, BoardState, WrongMove } from '@/api/types';
import { isFinished, playUci, type PuzzleState } from '@/features/puzzle/puzzleMachine';

import { drawnOn } from '../board/hand';
import { drillTurn, type Drill } from '../drill';
import { lineFrom, shownFen } from './line';
import { START_FEN, type Board, type Line, type Thread } from './model';
import { leadOf } from './play';
import { isInGameBefore, ownLine } from './soFar';
import { drillOf, sessionOf } from './subjects';
import { waitingOf } from './waiting';
import { walkOf } from './walk';

const told = (moves: Line['moves']): BoardMove[] => moves.map(({ uci, san, by }) => ({ uci, san, by }));

function puzzleStatus(puzzle: PuzzleState | null): BoardPuzzle['status'] {
  if (!puzzle) return 'summary';
  if (isFinished(puzzle)) return puzzle.phase as BoardPuzzle['status'];
  return puzzle.phase === 'revealing' ? 'failed' : 'solving';
}

/** The move that the board has called good, while it asks how to go on and once the player looks for the better one. */
function goodMove(puzzle: PuzzleState | null): WrongMove | null {
  const { phase, other } = puzzle ?? {};
  return other && (phase === 'choosing' || phase === 'solving') ? { fen: other.fen, uci: other.uci, san: other.san } : null;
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

/** The thread the board is in tells of a lesson that waits, and of what the coach said while it watched. */
export type Around = Pick<Thread, 'boards' | 'active' | 'watch'>;

export function boardForCoach(board: Board, around: Around | null = null, answer: BoardAnswer | null = null): BoardState {
  const { subject, show, trial, line } = board;
  // One that is over and still on show counts too: what is pressed at its end is an answer to it.
  const lesson = subject.kind === 'walk' ? board : around ? walkOf(around) : null;
  const fen = shownFen(board);
  const base = {
    event_id: null,
    puzzle: null,
    game: null,
    lesson: null,
    walk: lesson ? { id: (lesson.subject as { readonly id: string }).id } : null,
    drawn: drawnOn(board.drawn, fen),
    orientation: board.side,
    fen,
    answer,
  };

  // A layer says where it began and what was played from there.
  const layer = show
    ? { start_fen: show.start, moves: show.steps.slice(0, show.at).map(({ uci, san }): BoardMove => ({ uci, san, by: 'coach' })) }
    : trial
      ? { start_fen: trial.line.start, moves: told(trial.line.moves) }
      : null;
  if (show?.event) return { ...base, mode: show.steps.length > 0 ? 'line' : 'position', event_id: show.event, ...layer! };
  if (trial?.find) return { ...base, mode: 'find_move', event_id: trial.find.id, ...layer! };

  const waits = waitingOf(board);
  if (waits) {
    const puzzle = { set_id: null, puzzle_id: waits.puzzle, index: 0, status: 'solving', wrong_moves: [], hints: 0, revealed: false } as const;
    return { ...base, mode: 'puzzle', puzzle, ...(layer ?? { start_fen: line.start, moves: told(line.moves) }) };
  }
  // A game that goes on from a puzzle is a game like any other.
  const session = subject.kind === 'puzzles' ? sessionOf(board) : null;
  if (session) {
    const { puzzle } = session;
    const id = puzzle?.puzzle.id ?? null;
    const at = isInGameBefore(board) ? line : ownLine(board);
    const good = goodMove(puzzle);
    const said = around?.watch.said.filter((one) => one.set === session.set.id && one.puzzle === id).map((one) => one.text) ?? [];
    return {
      ...base,
      mode: 'puzzle',
      puzzle: {
        set_id: session.set.id,
        puzzle_id: id,
        index: session.index,
        status: puzzleStatus(puzzle),
        wrong_moves: puzzle?.wrongMoves ?? [],
        hints: puzzle?.hints ?? 0,
        revealed: puzzle?.revealed ?? false,
        ...(good ? { good_move: good } : {}),
        ...(said.length > 0 ? { said } : {}),
      },
      // The moves before the puzzle are only told where one of them is on the board, and the question is about that.
      ...(layer ?? { start_fen: at.start, moves: told(at.moves) }),
    };
  }
  if (subject.kind === 'lesson' && subject.branch) {
    const drill = drillOf(board);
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
  // A game the server has is named, with the position on the board as the start.
  if (subject.kind === 'game' || subject.kind === 'ai') {
    const game = { game_id: subject.id, ply: trial?.retryOf ? trial.retryOf - 1 : line.cursor };
    return { ...base, mode: 'free', game, ...(layer ?? { start_fen: base.fen, moves: [] }) };
  }
  // The server knows the lesson's step, and what a note's board shows is all there is to it.
  if (subject.kind === 'walk') return { ...base, mode: 'free', ...(layer ?? { start_fen: base.fen, moves: [] }) };
  if (subject.kind === 'note') return { ...base, mode: 'free', ...(layer ?? { start_fen: line.start, moves: told(line.moves.slice(0, line.cursor)) }) };
  const lead = line.cursor < leadOf(board) ? 0 : leadOf(board);
  return { ...base, mode: 'free', ...(layer ?? { start_fen: line.moves[lead - 1]?.fen ?? line.start, moves: told(line.moves.slice(lead)) }) };
}
