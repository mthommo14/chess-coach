import type { BoardEvent, TriedMove } from '@/api/types';

import { canMove, move } from './moves';
import { canStep, lineFrom, shownFen, shownMove, step } from './line';
import {
  endShow, endTrial, holdFor, isAsked, isShowing, judge, leaveShow, makeShow, outOf, pauseShow, playLead, playNext, playShow, pointOf, rest, retryMove, scoreStep, showEvent, startShow, startTrial, triedFirst, tryMove,
} from './layers';
import { freeBoard, newBoard, START_FEN, type Board } from './model';
import { conceals, stripOf } from './status';

const moves = (text: string) => text.split(' ').map((uci) => ({ uci }));
const game = (cursor: number): Board => ({
  ...newBoard('g', { kind: 'game', id: '1', outcome: 'lost', opponent: null, endedAt: null, players: null, ready: true, moments: null, toSee: [] }),
  line: { ...lineFrom(START_FEN, moves('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'), (index) => (index % 2 ? 'engine' : 'me')), cursor },
});
const steps = (text: string) => text.split(' ').map((uci) => ({ uci, san: uci, says: `${uci}.`, attacks: [] as string[], cp: null }));
/** 3.Qh5 as if it were the mistake: shown from the position before it. */
const why = (board: Board) => makeShow({ kind: 'why', title: '3.Qh5', ask: 'Why is 3.Qh5 bad?', start: board.line.moves[3]!.fen, steps: steps('d1h5 g7g6 h5f3 g8f6') }, true);

describe('a trial', () => {
  test('starts by itself with a move in a finished game, and one press takes it all back', () => {
    const before = game(4);
    const tried = move(move(before, 'd2d4', 0), 'e5d4', 0);
    expect(tried.trial!.line.moves.map((one) => one.san)).toEqual(['d4', 'exd4']);
    expect(tried.line).toBe(before.line);
    expect(endTrial(tried)).toEqual(before);
  });

  test('keeps the last move of the game marked until something is tried', () => {
    const trying = startTrial(game(4));
    expect(shownMove(trying)).toEqual({ from: 'b8', to: 'c6' });
    expect(shownMove(tryMove(trying, 'd2d4'))).toEqual({ from: 'd2', to: 'd4' });
  });

  test('a position with a pawn to take in passing marks the move that put it there', () => {
    const on = (start: string): Board => ({ ...freeBoard('n'), line: { start, moves: [], cursor: 0 } });
    const note = on('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2');
    expect(shownMove(note)).toEqual({ from: 'd7', to: 'd5' });
    expect(shownMove(startTrial(note))).toEqual({ from: 'd7', to: 'd5' });
    expect(shownMove(on('4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 2'))).toEqual({ from: 'e2', to: 'e4' });
    expect(shownMove(on('4k3/8/8/3pP3/8/8/8/4K3 w - - 0 2'))).toBeNull();
  });

  test('an illegal move starts nothing', () => {
    const board = game(4);
    expect(tryMove(board, 'd2d5')).toBe(board);
  });

  test('stepping stays inside it, and a move from an earlier place replaces the rest', () => {
    const tried = tryMove(tryMove(startTrial(game(4)), 'd2d4'), 'e5d4');
    const back = step(step(tried, -1), -1);
    expect(canStep(back, -1)).toBe(false);
    expect(tryMove(back, 'd2d3').trial!.line.moves.map((one) => one.san)).toEqual(['d3']);
  });
});

describe('a board that comes to rest, because the next thing is on another one', () => {
  test('stays in its own line where the demonstration left it, and nothing waits to go on', () => {
    const board = game(6);
    // The moves of the game themselves, shown up to the fourth.
    const shown = startShow(board, makeShow({ kind: 'line', title: 'The game', ask: null, start: START_FEN, steps: steps('e2e4 e7e5 f1c4 b8c6 d1h5'), until: 4 }, true));
    expect(isShowing(shown)).toBe(true);
    expect(rest(shown)).toMatchObject({ show: null, trial: null, line: { cursor: 4 } });
    // 3.Qh5 g6 is another move than the one in the game, so the last thing they have in common is 3.Qh5.
    expect(rest(startShow(board, why(board)))).toMatchObject({ show: null, line: { cursor: 5 } });
  });

  test('keeps a line from another position, at its point and standing still', () => {
    const elsewhere = makeShow({ kind: 'line', title: 'A rook', ask: null, start: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', steps: steps('h1h8 e8d7'), until: 1 }, true);
    const still = rest(startShow(game(4), elsewhere));
    expect(still).toMatchObject({ show: { at: 1, playing: false }, line: { cursor: 4 } });
    expect(isShowing(still)).toBe(false);
  });
});

describe('a demonstration', () => {
  test('plays each move once, then gives the board back before the mistake', () => {
    const board = game(5);
    let shown = startShow(board, why(board));
    const seen: string[] = [];
    for (let guard = 0; shown.show && guard < 20; guard += 1) {
      seen.push(shownFen(shown));
      shown = playNext(shown);
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(shown).toMatchObject({ show: null, retry: 5 });
    expect(shown.line.cursor).toBe(4);
  });

  test('does nothing by itself once it is paused, and stepping pauses it', () => {
    const board = game(5);
    const paused = pauseShow(startShow(board, why(board)));
    expect(playNext(paused)).toBe(paused);
    expect(step(playNext(startShow(board, why(board))), 1).show).toMatchObject({ at: 2, playing: false });
    expect(playShow(paused).show!.playing).toBe(true);
  });

  test('gives the pieces to the player at any moment, by a move, as a trial from there', () => {
    const board = game(5);
    const shown = step(startShow(board, why(board)), 2);
    // Nothing is locked while the coach shows something: a move is tried from the step on the board.
    expect(canMove(shown)).toBe(true);
    const moved = move(shown, 'h5h7', 0);
    expect(moved.show).toBeNull();
    expect(moved.trial!.line.start).toBe(shownFen(shown));
    expect(moved.trial!.line.moves.map((one) => one.san)).toEqual(['Qxh7']);
    expect(endTrial(moved).line).toBe(board.line);
    expect(move(shown, 'h5a1', 0)).toBe(shown);
  });

  test('goes back to the move it was about when it is left', () => {
    const board = game(5);
    expect(leaveShow(startShow(board, why(board)))).toMatchObject({ show: null, retry: null, line: { cursor: 5 } });
    expect(leaveShow(endShow(startShow(board, why(board))))).toMatchObject({ retry: null, line: { cursor: 5 } });
  });

  test('takes one press to leave a move of the game that was tried again, and two while its answer is shown', () => {
    const tried = tryMove(retryMove(game(5), 3), 'd2d4');
    expect(tried.trial!.retryOf).toBe(3);
    expect(outOf(tried)).toMatchObject({ show: null, trial: null, retry: null, line: { cursor: 3 } });
    const shown = { ...tried, show: startShow(game(5), why(game(5))).show };
    expect(outOf(shown)).toEqual(tried);
    expect(outOf(startShow(game(5), why(game(5))))).toMatchObject({ show: null, retry: null, line: { cursor: 5 } });
    expect(outOf(retryMove(game(5), 3))).toMatchObject({ retry: null, line: { cursor: 3 } });
  });

  test('holds longer on a move that attacks two things', () => {
    const show = makeShow({ kind: 'why', title: '', start: START_FEN, steps: [{ ...steps('e2e4')[0]!, attacks: ['d5', 'f5'] }, ...steps('e7e5')] }, true);
    expect(holdFor(show)).toBe(700);
    expect(holdFor({ ...show, at: 1 })).toBe(3000);
    expect(holdFor({ ...show, at: 2 })).toBe(2000);
  });

  test('lets the arrows of a plan be read before its first move', () => {
    const arrows = [{ from: 'e2', to: 'e4', tone: 'good' as const }, { from: 'e4', to: 'e5', tone: 'bad' as const }];
    const plan = makeShow({ kind: 'why', title: '', start: START_FEN, steps: steps('e2e4 e7e5'), arrows }, true);
    expect(holdFor(plan)).toBe(2000);
    expect(holdFor({ ...plan, arrows: arrows.slice(1) })).toBe(700);
  });

  test('stops after six half-moves and leaves the rest to step through', () => {
    const show = makeShow({ kind: 'why', title: '', start: START_FEN, steps: steps('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6') }, true);
    expect(show).toMatchObject({ until: 6 });
    expect(show.steps).toHaveLength(8);
  });

  test('keeps the first score of a step, so nothing changes twice', () => {
    const board = startShow(game(5), why(game(5)));
    const fen = board.show!.steps[0]!.fen;
    const scored = scoreStep(board, fen, -40);
    expect(scored.show!.steps[0]!.cp).toBe(-40);
    expect(scoreStep(scored, fen, 10)).toBe(scored);
    expect(scoreStep(board, START_FEN, 10)).toBe(board);
  });
});

describe('what the coach puts on the board', () => {
  const event: BoardEvent = {
    id: 'e1', kind: 'line', fen: START_FEN, orientation: 'white', caption: 'The idea', arrows: [], highlights: [], prompt: null, answers: [], answer_kind: null, point: 1,
    moves: [{ uci: 'e2e4', san: 'e4', note: 'Takes the centre.' }, { uci: 'e7e5', san: 'e5', note: null }],
  };

  test('a line stops where it makes its point, and plays on when asked', () => {
    const at = playNext(playNext(showEvent(freeBoard('a'), event, true)));
    expect(at.show).toMatchObject({ at: 1, playing: false, event: 'e1' });
    // It says so, and asks: nobody has to find out that a button is there.
    expect(pointOf(at.show!)).toBe(1);
    expect(stripOf(at).left).toBe('Here is the point. Play on?');
    expect(stripOf(playShow(at)).left).toBe('The coach is showing you');
    expect(playNext(playShow(at)).show!.at).toBe(2);
    expect(stripOf(step(at, 1)).left).toBe('That is the whole line');
    expect(stripOf(step(at, -1)).left).toBe('Go on when you like.');
  });

  test('a line without a point is played whole, however long it is', () => {
    const long = steps('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6').map(({ uci, san }) => ({ uci, san, note: null }));
    let at = showEvent(freeBoard('a'), { ...event, point: null, moves: long }, true);
    expect(pointOf(at.show!)).toBeNull();
    for (let count = 0; count < long.length; count += 1) at = playNext(at);
    expect(at.show).toMatchObject({ at: long.length, playing: true });
    expect(playNext(at).show).toBeNull();
  });

  test('a move to find is a trial of its own', () => {
    const asked = showEvent({ ...game(5), revealed: true }, { ...event, kind: 'find_move', prompt: 'White to move.', moves: [] }, true);
    expect(asked.trial!.find!.id).toBe('e1');
    expect(shownFen(asked)).toBe(START_FEN);
    expect(endTrial(asked).line.cursor).toBe(5);
    // Stockfish keeps the answer to itself until a move is played.
    expect(conceals(asked)).toBe(true);
    expect(conceals(tryMove(asked, 'e2e4'))).toBe(false);
  });
});

describe('a question the coach plays up to', () => {
  const event: BoardEvent = {
    id: 'e2', kind: 'find_move', fen: lineFrom(START_FEN, moves('e2e4 e7e5'), 'coach').moves[1]!.fen, orientation: 'white', caption: '', arrows: [], highlights: [], prompt: 'White to move.', moves: [], answers: [{ uci: 'g1f3', san: 'Nf3', win: 50 }], answer_kind: 'best',
    lead: { fen: START_FEN, moves: [{ uci: 'e2e4', san: 'e4', note: null }, { uci: 'e7e5', san: 'e5', note: null }] },
  };

  test('is asked once its moves have been played, and the first move after them is the answer', () => {
    let board = showEvent(freeBoard('a'), event, true);
    expect(shownFen(board)).toBe(START_FEN);
    expect(isAsked(board.trial!)).toBe(false);
    board = playLead(playLead(board));
    expect(shownFen(board)).toBe(event.fen);
    expect(isAsked(board.trial!)).toBe(true);
    expect(playLead(board)).toBe(board);
    expect(triedFirst(move(board, 'g1f3', 0).trial!)).toMatchObject({ san: 'Nf3', by: 'me' });
  });

  test('stands ready at once when nothing plays by itself', () => {
    expect(isAsked(showEvent(freeBoard('a'), event, false).trial!)).toBe(true);
  });

  test('is not answered by a move made before it was asked', () => {
    const early = move(playLead(showEvent(freeBoard('a'), event, true)), 'c7c5', 0);
    expect(early.trial).toMatchObject({ find: null, lead: 0 });
    expect(early.trial!.line.moves.map((one) => one.san)).toEqual(['e4', 'c5']);
  });
});

test('the review says what the move tried in place of a mistake is worth, while it is the one on the board', () => {
  const again = move(retryMove(game(5), 5), 'd1f3', 0);
  const judged = { uci: 'd1f3', san: 'Qf3', label: 'Good', mark: null, comment: 'Fine.', reply_line: [], eval_cp: 20 } as unknown as TriedMove;
  expect(judge(again, judged).trial!.judged).toBe(judged);
  expect(judge(again, { ...judged, uci: 'd1h5' })).toBe(again);
  expect(move(step(judge(again, judged), -1), 'd2d3', 0).trial!.judged).toBeNull();
  // Whoever has found the best move knows it from then on.
  expect(judge(again, judged).subject).toBe(again.subject);
  expect(judge(again, { ...judged, label: 'Best' }).subject).toMatchObject({ told: [5] });
});

test('the best line is kept back while a move is played again, and shown once one is tried', () => {
  const again = retryMove({ ...game(5), revealed: true }, 5);
  expect(conceals(again)).toBe(true);
  expect(conceals({ ...again, revealed: true })).toBe(false);
  expect(conceals(tryMove(again, 'd1f3'))).toBe(false);
  expect(conceals(game(5))).toBe(false);
});
