import type { GameReview, Lesson, LessonLine, LessonMove, Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import { boardForCoach } from './forCoach';
import { makeShow, showEvent, startShow, startTrial } from './layers';
import { step } from './line';
import { newTab, newWorkspace, START_FEN, type Tab } from './model';
import { canMove, move } from './moves';
import { parseWorkspace, serialise } from './persist';
import { engineMove, playFen, playFrom, share } from './play';
import { conceals, contextOf, controllerOf, turnText, wayBack } from './status';
import {
  actOnPuzzle, beginDrill, chooseBranch, drillAnswer, drillOf, endDrill, gameLoaded, gameTab, isUnsolved, lessonLoaded, lessonTab, missOf, openPuzzle, setLoaded, setTab, sharedMoves,
} from './subjects';

const PUZZLES = fixtures as unknown as Puzzle[];
const FORK = PUZZLES.find((one) => one.id === 'mine:143211223344:21:missed_chance')!; // Ne7+ Kh8 Nxc8
const OTHER = PUZZLES.find((one) => one.id === 'lichess:01K7p')!;
const SET = { id: 's1', title: 'My games', count: 2, attempted: 0, puzzles: [FORK, OTHER] } as unknown as PuzzleSet;
const opened = () => actOnPuzzle(setLoaded(setTab('p', 's1'), SET, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });

const lessonMove = (uci: string, san: string, by: 'you' | 'opponent'): LessonMove => ({ uci, san, by, note: null, win: 50, popularity: null, games: 0, source: 'book' });
const START = [lessonMove('e2e4', 'e4', 'you'), lessonMove('e7e5', 'e5', 'opponent')];
const branch = (id: string, ...moves: LessonMove[]): LessonLine => ({ id, name: id, drills: 0, last_mistakes: null, moves: [...START, ...moves] });
const VIENNA = branch('vienna', lessonMove('b1c3', 'Nc3', 'you'), lessonMove('g8f6', 'Nf6', 'opponent'));
const LESSON = { id: 'l1', side: 'white', opening: { name: 'Vienna Game', eco: 'C25' }, lines: [VIENNA, branch('italian', lessonMove('g1f3', 'Nf3', 'you'))] } as unknown as Lesson;
const learning = () => lessonLoaded(lessonTab('l', { id: 'l1' }), LESSON, VIENNA);

const REVIEW = {
  id: 'g1', time_class: 'rapid', outcome: 'lost', color: 'white',
  moves: [
    { uci: 'e2e4', san: 'e4', by: 'you', stop: false },
    { uci: 'e7e5', san: 'e5', by: 'opponent', stop: true },
    { uci: 'd1h5', san: 'Qh5', by: 'you', stop: true },
  ].map((one, index) => ({ ...one, ply: index + 1, fen_before: index === 0 ? START_FEN : '' })),
} as unknown as GameReview;
const reviewed = () => gameLoaded(gameTab('g', REVIEW), REVIEW);

describe('a finished game', () => {
  test('opens at the player\'s first move worth stopping at, and keeps its place after that', () => {
    const tab = reviewed();
    expect(tab.line.cursor).toBe(3);
    expect(contextOf(tab)).toBe('2.Qh5');
    const back = step(tab, -2);
    expect(gameLoaded(back, REVIEW)).toBe(back);
    expect(gameLoaded(back, REVIEW, 2).line.cursor).toBe(2);
  });

  test('is told to the coach by its id and move, on the player\'s own side', () => {
    const told = boardForCoach({ ...reviewed(), orientation: 'black' });
    expect(told).toMatchObject({ mode: 'free', game: { game_id: 'g1', ply: 3 }, orientation: 'white', moves: [], start_fen: told.fen });
  });
});

describe('a puzzle', () => {
  test('counts a wrong move, leaves the board as it was and asks again', () => {
    const tab = opened();
    const missed = move(tab, 'd5c7', 0);
    expect(missed.line.moves).toEqual(tab.line.moves);
    expect(missOf(missed)!.san).toBe('Nc7');
    expect(turnText(missed).text).toBe('Your move again');
    expect(missOf(move(missed, 'd5e7', 0))).toBeNull();
  });

  test('a trial never counts', () => {
    const tab = opened();
    const tried = move(startTrial(tab), 'd5c7', 0);
    expect(tried.subject).toBe(tab.subject);
    expect(conceals(tried)).toBe(true);
    expect(wayBack(tried)).toBe('Back to puzzle');
  });

  test('hides the engine\'s line until it is asked for or the puzzle is over', () => {
    const tab = opened();
    expect(conceals(tab)).toBe(true);
    expect(conceals({ ...tab, revealed: true })).toBe(false);
    expect(isUnsolved(actOnPuzzle(tab, { type: 'reveal', now: 1 }))).toBe(false);
  });

  test('a line shown by the coach that plays the answer counts as having seen it', () => {
    const tab = opened();
    const show = makeShow({ kind: 'line', title: '', start: FORK.fen, steps: [{ uci: 'd5e7', san: 'Ne7+', says: null, attacks: [], cp: null }] }, true);
    expect(isUnsolved(startShow(tab, show))).toBe(false);
  });

  test('only a puzzle already done, or the one to do next, opens', () => {
    const tab = opened();
    expect(openPuzzle(tab, 1, 0)).toBe(tab);
    const skipped = actOnPuzzle(tab, { type: 'skip', now: 1 });
    expect(contextOf(openPuzzle(skipped, 1, 0))).toMatch(/^Puzzle 2/);
  });

  test('is told with its wrong tries', () => {
    expect(boardForCoach(move(opened(), 'd5c7', 0))).toMatchObject({ mode: 'puzzle', puzzle: { set_id: 's1', index: 0, status: 'solving', wrong_moves: [{ uci: 'd5c7' }] } });
  });
});

describe('a lesson', () => {
  test('opens on the opening itself, and the lesson\'s move goes on along the line', () => {
    const tab = learning();
    expect(sharedMoves(LESSON)).toBe(2);
    expect(tab.line.cursor).toBe(2);
    expect(move(tab, 'b1c3', 0)).toMatchObject({ trial: null, line: { cursor: 3 } });
    expect(move(tab, 'd1h5', 0).trial!.line.moves).toHaveLength(1);
  });

  test('a drill waits for the player and answers for the other side', () => {
    let tab = beginDrill(learning(), VIENNA);
    expect(turnText(tab)).toMatchObject({ text: 'Your move', mine: 'white' });
    tab = move(tab, 'd2d4', 0);
    expect(tab.line.moves).toHaveLength(0);
    expect(turnText(tab).text).toBe('Your move again');
    expect(boardForCoach(tab).lesson).toMatchObject({ part: 'drill', finished: false, wrong_moves: [{ fen: START_FEN, uci: 'd2d4', san: 'd4' }] });
    tab = move(tab, 'e2e4', 0);
    expect(canMove(tab)).toBe(false);
    expect(drillAnswer(tab).line.moves).toHaveLength(2);
    expect(endDrill(drillAnswer(tab), LESSON)).toMatchObject({ line: { cursor: 2 } });
    expect(drillOf(chooseBranch(tab, LESSON, VIENNA))).toBeNull();
  });
});

describe('who has the pieces, and whose turn it is', () => {
  const play = newTab('a', { kind: 'play', label: null });
  test('only the player, until the coach is let in or shows something', () => {
    expect(controllerOf(play)).toBe('you');
    expect(controllerOf(share(play, true))).toBe('shared');
    expect(controllerOf(startTrial(share(play, true)))).toBe('you');
    expect(controllerOf(startShow(play, makeShow({ kind: 'line', title: '', start: START_FEN, steps: [] }, false)))).toBe('coach');
  });

  test('says it in the words on the board', () => {
    expect(turnText(play)).toEqual({ text: 'Your move', side: 'white', mine: 'white' });
    expect(turnText(move(play, 'e2e4', 0)).text).toBe('Stockfish thinking');
    expect(turnText(move(startTrial(play), 'e2e4', 0)).text).toBe('Black to move');
    expect(turnText({ ...reviewed(), retry: 3 }).text).toBe('Your move again');
    const show = makeShow({ kind: 'why', title: '', start: START_FEN, steps: ['e2e4', 'e7e5'].map((uci) => ({ uci, san: uci, says: null, attacks: [], cp: null })) }, true);
    expect(turnText({ ...play, show: { ...show, at: 2 } }).text).toBe('Showing 2 of 2');
  });
});

test('a game played on goes to the coach with where it began and who played what', () => {
  const from = reviewed();
  const on = playFrom('b', from, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'Rapid loss');
  const one = move({ ...on, orientation: 'white' }, 'e7e5', 0);
  const two = engineMove(one, playFen(one), 'g1f3');
  expect(boardForCoach(two)).toMatchObject({
    mode: 'free', game: null, orientation: 'black', start_fen: on.line.start,
    moves: [{ uci: 'e7e5', san: 'e5', by: 'me' }, { uci: 'g1f3', san: 'Nf3', by: 'engine' }],
  });
});

test('an answer to the coach carries the coach\'s own event', () => {
  const event = { id: 'e1', kind: 'find_move', fen: START_FEN, orientation: 'white', caption: '', arrows: [], highlights: [], prompt: '', answers: [], answer_kind: 'best', moves: [] } as const;
  const asked = move(showEvent(reviewed(), event, false), 'e2e4', 0);
  expect(boardForCoach(asked, { event_id: 'e1', uci: 'e2e4', san: 'e4' })).toMatchObject({ mode: 'find_move', event_id: 'e1', start_fen: START_FEN, moves: [{ uci: 'e2e4' }], answer: { uci: 'e2e4' } });
});

describe('after a reload', () => {
  const again = (tab: Tab) => {
    const space = { ...newWorkspace('x'), tabs: [tab], active: tab.id };
    return parseWorkspace(JSON.parse(JSON.stringify(serialise(space))), 'fresh', 5).tabs[0]!;
  };

  test('a game, a trial and a draft are where they were', () => {
    const tab = { ...move(reviewed(), 'g8f6', 0), draft: 'why?' };
    expect(again(tab)).toEqual(tab);
  });

  test('a demonstration waits, and a half-solved puzzle starts again with what counts', () => {
    const show = makeShow({ kind: 'why', title: '', start: START_FEN, steps: [{ uci: 'e2e4', san: 'e4', says: null, attacks: [], cp: null }] }, true);
    expect(again(startShow(reviewed(), show)).show!.playing).toBe(false);
    const half = again(move(opened(), 'd5c7', 0));
    expect(half.line.moves).toEqual([]);
    expect(half.subject).toMatchObject({ session: { puzzle: { phase: 'intro', mistakes: 1 } } });
  });

  test('anything unreadable is a fresh board', () => {
    for (const bad of [null, 'x', { version: 9 }, { version: 1, tabs: [{}] }]) expect(parseWorkspace(bad, 'fresh', 0).active).toBe('fresh');
  });
});
