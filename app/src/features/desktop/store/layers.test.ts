import type { BoardEvent } from '@/api/types';

import { canMove, move } from './moves';
import { canStep, lineFrom, shownFen, shownMove, step } from './line';
import { endShow, endTrial, holdFor, leaveShow, makeShow, pauseShow, playNext, playShow, retryMove, scoreStep, showEvent, startShow, startTrial, takeOver, tryMove } from './layers';
import { newTab, START_FEN, type Tab } from './model';
import { conceals } from './status';

const moves = (text: string) => text.split(' ').map((uci) => ({ uci }));
const game = (cursor: number): Tab => ({
  ...newTab('g', { kind: 'game', id: '1', speed: 'rapid', outcome: 'lost', ready: true }),
  line: { ...lineFrom(START_FEN, moves('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'), (index) => (index % 2 ? 'engine' : 'me')), cursor },
});
const steps = (text: string) => text.split(' ').map((uci) => ({ uci, san: uci, says: `${uci}.`, attacks: [] as string[], cp: null }));
/** 3.Qh5 as if it were the mistake: shown from the position before it. */
const why = (tab: Tab) => makeShow({ kind: 'why', title: '3.Qh5', ask: 'Why is 3.Qh5 bad?', start: tab.line.moves[3]!.fen, steps: steps('d1h5 g7g6 h5f3 g8f6') }, true);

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

  test('an illegal move starts nothing', () => {
    const tab = game(4);
    expect(tryMove(tab, 'd2d5')).toBe(tab);
  });

  test('stepping stays inside it, and a move from an earlier place replaces the rest', () => {
    const tried = tryMove(tryMove(startTrial(game(4)), 'd2d4'), 'e5d4');
    const back = step(step(tried, -1), -1);
    expect(canStep(back, -1)).toBe(false);
    expect(tryMove(back, 'd2d3').trial!.line.moves.map((one) => one.san)).toEqual(['d3']);
  });
});

describe('a demonstration', () => {
  test('plays each move once, then gives the board back before the mistake', () => {
    const tab = game(5);
    let shown = startShow(tab, why(tab));
    const seen: string[] = [];
    for (let guard = 0; shown.show && guard < 20; guard += 1) {
      seen.push(shownFen(shown));
      shown = playNext(shown);
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(shown).toMatchObject({ show: null, retry: 5, note: { title: 'Back to you.' } });
    expect(shown.line.cursor).toBe(4);
    expect(shown.last!.title).toBe('3.Qh5');
  });

  test('does nothing by itself once it is paused, and stepping pauses it', () => {
    const tab = game(5);
    const paused = pauseShow(startShow(tab, why(tab)));
    expect(playNext(paused)).toBe(paused);
    expect(step(playNext(startShow(tab, why(tab))), 1).show).toMatchObject({ at: 2, playing: false });
    expect(playShow(paused).show!.playing).toBe(true);
  });

  test('takes no moves from the player until they take over, which is a trial from there', () => {
    const tab = game(5);
    const shown = step(startShow(tab, why(tab)), 2);
    expect(canMove(shown)).toBe(false);
    expect(move(shown, 'h5f3', 0)).toBe(shown);
    const taken = takeOver(shown);
    expect(taken).toMatchObject({ show: null, coachUp: false });
    expect(shownFen(taken)).toBe(shownFen(shown));
    expect(endTrial(taken).line).toBe(tab.line);
  });

  test('goes back to the move it was about when it is left', () => {
    const tab = game(5);
    expect(leaveShow(startShow(tab, why(tab)))).toMatchObject({ show: null, retry: null, line: { cursor: 5 } });
    expect(leaveShow(endShow(startShow(tab, why(tab))))).toMatchObject({ retry: null, line: { cursor: 5 } });
  });

  test('holds longer on a move that attacks two things', () => {
    const show = makeShow({ kind: 'why', title: '', start: START_FEN, steps: [{ ...steps('e2e4')[0]!, attacks: ['d5', 'f5'] }, ...steps('e7e5')] }, true);
    expect(holdFor(show)).toBe(700);
    expect(holdFor({ ...show, at: 1 })).toBe(3000);
    expect(holdFor({ ...show, at: 2 })).toBe(2000);
  });

  test('stops after six half-moves and leaves the rest to step through', () => {
    const show = makeShow({ kind: 'why', title: '', start: START_FEN, steps: steps('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6') }, true);
    expect(show).toMatchObject({ until: 6 });
    expect(show.steps).toHaveLength(8);
  });

  test('keeps the first score of a step, so nothing changes twice', () => {
    const tab = startShow(game(5), why(game(5)));
    const fen = tab.show!.steps[0]!.fen;
    const scored = scoreStep(tab, fen, -40);
    expect(scored.show!.steps[0]!.cp).toBe(-40);
    expect(scoreStep(scored, fen, 10)).toBe(scored);
    expect(scoreStep(tab, START_FEN, 10)).toBe(tab);
  });
});

describe('what the coach puts on the board', () => {
  const event: BoardEvent = {
    id: 'e1', kind: 'line', fen: START_FEN, orientation: 'white', caption: 'The idea', arrows: [], highlights: [], prompt: null, answers: [], answer_kind: null, point: 1,
    moves: [{ uci: 'e2e4', san: 'e4', note: 'Takes the centre.' }, { uci: 'e7e5', san: 'e5', note: null }],
  };

  test('a line stops where it makes its point, and plays on when asked', () => {
    const at = playNext(playNext(showEvent(newTab('a', { kind: 'play', label: null }), event, true)));
    expect(at.show).toMatchObject({ at: 1, playing: false, event: 'e1' });
    expect(playNext(playShow(at)).show!.at).toBe(2);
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

test('the best line is kept back while a move is played again, and shown once one is tried', () => {
  const again = retryMove({ ...game(5), revealed: true }, 5);
  expect(conceals(again)).toBe(true);
  expect(conceals({ ...again, revealed: true })).toBe(false);
  expect(conceals(tryMove(again, 'd1f3'))).toBe(false);
  expect(conceals(game(5))).toBe(false);
});
