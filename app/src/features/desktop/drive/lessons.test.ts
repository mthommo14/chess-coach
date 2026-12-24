/** What the page of lessons shows on its board goes on in a thread, with the words of its step. */
import { api, ApiError } from '@/api/client';
import type { LessonLine, Lesson, Walk, WalkReply } from '@/api/types';

import { chooseBranch, drillAnswer, drillOf, drillTry, lessonBoard, lessonLoaded } from '../store/subjects';
import { START_FEN } from '../store/model';
import { canMove } from '../store/moves';
import { lineFrom, shownFen } from '../store/line';
import { stripOf } from '../store/status';
import { hideToast } from '../toast';
import { walkBoard, walkStep } from '../store/walk';
import { workspace } from '../store/workspace';
import { changeDrill, drillLesson, goOn, goPart, hint, lookAt, openWalk, playOnBoard, showMe, stepTo, teach, visit } from './actions';

jest.mock('../motion', () => ({ reducedMotion: () => true }));

const step = (id: string, says: string): Walk =>
  ({
    id: 'walk-1', title: 'The Italian Game', opening: null, note: null, side: 'white', how: 'together', parts: [], part: '1', step: 1, steps: 2, status: 'going', says, choices: null,
    board: { id, kind: 'position', fen: START_FEN, orientation: 'white', caption: '', arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null, lead: null },
  }) as unknown as Walk;
const said = () => JSON.stringify(workspace.active().chat.items);
afterAll(() => {
  workspace.keepNow();
  hideToast();
});

test('pressing play on the page of lessons opens the thread of the lesson, and goes on there', async () => {
  const goWalk = jest.spyOn(api, 'goWalk').mockResolvedValue(step('two', 'Now the bishop.'));
  const first = step('one', 'White takes the centre.');
  visit('lessons');
  lookAt([walkStep(walkBoard('look', first), first, { plays: false })]);
  goOn();
  expect(workspace.get().library).toBeNull();
  expect(workspace.onShow().subject).toMatchObject({ kind: 'walk', id: 'walk-1' });
  expect(said()).toContain('White takes the centre.');
  await Promise.resolve();
  await Promise.resolve();
  expect(goWalk).toHaveBeenCalledWith('walk-1', { to: 'next' });
  expect(workspace.onShow().subject).toMatchObject({ walk: { board: { id: 'two' } } });
  expect(said()).toContain('Now the bishop.');
});

test('a line of a lesson begins from memory in one press', () => {
  const moves = lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'e7e5' }], 'lesson').moves.map((move, index) => ({ ...move, by: index % 2 ? 'opponent' : 'you' }));
  const line = { id: 'l2', name: 'If they play 1...e5', moves, drills: 0, last_mistakes: null } as unknown as LessonLine;
  const lesson = { id: 'lesson-1', side: 'white', opening: { name: 'Open Game', eco: 'C20' }, lines: [{ ...line, id: 'l1' }, line] } as unknown as Lesson;
  drillLesson(lesson, line);
  expect(workspace.onShow().subject).toMatchObject({ kind: 'lesson', id: 'lesson-1', branch: 'l2' });
  expect(drillOf(workspace.onShow())).toMatchObject({ at: 0, line: { id: 'l2' } });
});

test('a move on the board of a page is played there and nowhere else: not in a drill of the thread that stands at another position', () => {
  const lineOf = (id: string, ...ucis: string[]) =>
    ({ id, name: id, moves: lineFrom(START_FEN, ucis.map((uci) => ({ uci })), 'lesson').moves.map((move, index) => ({ ...move, by: index % 2 ? 'opponent' : 'you' })), drills: 0, last_mistakes: null }) as unknown as LessonLine;
  const [french, open] = [lineOf('french', 'e2e4', 'e7e6', 'd2d4', 'd7d5'), lineOf('open', 'e2e4', 'e7e5', 'g1f3', 'b8c6')];
  const lesson = { id: 'lesson-2', side: 'white', opening: { name: 'Pawn to e4', eco: 'C20' }, lines: [french, open] } as unknown as Lesson;
  drillLesson(lesson, french);
  const { id } = workspace.onShow();
  changeDrill((board) => drillAnswer(drillTry(board, 'e2e4')), id);
  const drill = drillOf(workspace.onShow());
  expect(drill).toMatchObject({ at: 2, mistakes: 0 });

  visit('lessons');
  lookAt([chooseBranch(lessonLoaded(lessonBoard('seen', lesson), lesson, open), lesson, open)]);
  stepTo(2);
  // The move of the line on the page, and a mistake in the other.
  playOnBoard('g1f3');
  expect(workspace.get().library).toBeNull();
  expect(workspace.onShow().id).toBe(id);
  expect(drillOf(workspace.onShow())).toEqual(drill);
});

describe('a lesson that is asked for on a page, with how it should go', () => {
  const ABOUT = { fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', orientation: 'white' } as const;
  const settled = async () => {
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  };

  test('begins on the position it is about, without a word of Stockfish on it, and its first step comes to the same board', async () => {
    let come = (_: Walk) => undefined as void;
    const startWalk = jest.spyOn(api, 'startWalk').mockReturnValue(new Promise((resolve) => (come = resolve)));
    teach({ note: 'tactics/back-rank' }, 'Back-rank mates', 'together', ABOUT);
    expect(startWalk).toHaveBeenCalledWith(expect.objectContaining({ note: 'tactics/back-rank', how: 'together' }));
    const waits = workspace.onShow();
    expect(shownFen(waits)).toBe(ABOUT.fen);
    expect(stripOf(waits)).toMatchObject({ left: 'Getting the lesson', right: null });
    expect(canMove(waits)).toBe(false);
    expect(workspace.active().choices).toBeNull();
    come(step('one', 'White takes the centre.'));
    await settled();
    expect(workspace.active().boards).toHaveLength(1);
    expect(workspace.onShow()).toMatchObject({ id: waits.id, subject: { kind: 'walk', id: 'walk-1', title: 'The Italian Game' } });
    expect(shownFen(workspace.onShow())).toBe(START_FEN);
    expect(said()).toContain('White takes the centre.');
  });

  test('says when it cannot begin, offers the ways again, and leaves the position to play on', async () => {
    jest.spyOn(api, 'startWalk').mockRejectedValue(new ApiError('unavailable', 'The notes are not here yet.', 503));
    teach({ note: 'tactics/back-rank' }, 'Back-rank mates', 'watch', ABOUT);
    await settled();
    expect(said()).toContain('The notes are not here yet.');
    expect(workspace.active().choices?.options).toHaveLength(3);
    expect(workspace.onShow().subject.kind).toBe('play');
    expect(shownFen(workspace.onShow())).toBe(ABOUT.fen);
  });
});

describe('an answer about a step that comes when the lesson has gone on to another one', () => {
  const OPEN_FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const settled = async () => {
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  };
  const question = (id: string, fen: string): Walk => {
    const plain = step(id, `The question of ${id}.`);
    return { ...plain, id: 'walk-2', choices: offered(`Of ${id}`), board: { ...plain.board, kind: 'find_move', fen, prompt: 'What would you play?' } };
  };
  const offered = (label: string) => ({ prompt: null, options: [{ label, message: label }] });
  const reply = (set: Partial<WalkReply>): WalkReply => ({ result: 'clue', says: 'About the old step.', line: [], arrows: [], highlights: [], tries: 1, choices: offered('Old'), ...set });
  const onStep = (id: string) => expect(workspace.onShow().subject).toMatchObject({ kind: 'walk', trying: null, walk: { board: { id } } });

  /** The first question is on the board. What the server is asked then answers only when the test says so. */
  function begin(asks: 'helpInWalk' | 'tryInWalk') {
    let come = (_: WalkReply) => undefined as void;
    let fail = (_: Error) => undefined as void;
    jest.spyOn(api, asks).mockReturnValue(new Promise((resolve, reject) => ([come, fail] = [resolve, reject])));
    jest.spyOn(api, 'goWalk').mockResolvedValue(question('second', OPEN_FEN));
    openWalk('walk-2', 'The Italian Game');
    workspace.change((board) => walkStep(board, question('first', START_FEN), { plays: false }));
    return { come: (answer: WalkReply) => come(answer), fail: () => fail(new ApiError('unavailable', 'Not now.', 503)) };
  }
  const nothingOfIt = () => {
    onStep('second');
    const board = workspace.onShow();
    expect([shownFen(board), board.line.moves, board.clue]).toEqual([OPEN_FEN, [], null]);
    expect(said()).toContain('The question of second.');
    expect(said()).not.toContain('About the old step.');
    expect(workspace.active().choices?.options.map(({ label }) => label)).toEqual(['Of second']);
  };

  test('marks nothing there, when it is a clue', async () => {
    const { come } = begin('helpInWalk');
    hint();
    goPart('2');
    await settled();
    come(reply({ highlights: ['e2'] }));
    await settled();
    nothingOfIt();
  });

  test('does not play the old answer from the new position', async () => {
    const { come } = begin('helpInWalk');
    showMe();
    goPart('2');
    await settled();
    // Legal in both positions, and the answer to only one of them.
    come(reply({ result: 'shown', line: [{ uci: 'g1f3', san: 'Nf3', says: 'It attacks e5.' }] as unknown as WalkReply['line'] }));
    await settled();
    nothingOfIt();
  });

  test('says nothing of a move that was played for the old question', async () => {
    const { come } = begin('tryInWalk');
    playOnBoard('g1f3');
    goPart('2');
    await settled();
    come(reply({ result: 'wrong' }));
    await settled();
    nothingOfIt();
  });

  test('leaves the move that is being looked at now, when the old one could not be judged', async () => {
    const { fail } = begin('tryInWalk');
    playOnBoard('g1f3');
    goPart('2');
    await settled();
    jest.spyOn(api, 'tryInWalk').mockReturnValue(new Promise(() => undefined));
    playOnBoard('f1c4');
    fail();
    await settled();
    expect(workspace.onShow().line.moves.map(({ uci }) => uci)).toEqual(['f1c4']);
    expect(workspace.onShow().subject).toMatchObject({ trying: 'f1c4' });
  });

  test('is taken as before while its own step is still on the board', async () => {
    const { come } = begin('helpInWalk');
    hint();
    come(reply({ highlights: ['e2'] }));
    await settled();
    onStep('first');
    expect(workspace.onShow().clue?.squares).toEqual(['e2']);
    expect(said()).toContain('About the old step.');
    expect(workspace.active().choices?.options.map(({ label }) => label)).toEqual(['Old']);
  });
});

test('what is asked for reads as a sentence, whatever the title is', () => {
  jest.spyOn(api, 'startWalk').mockReturnValue(new Promise(() => undefined));
  const asked = (source: Parameters<typeof teach>[0], title: string) => {
    teach(source, title, 'together');
    return workspace.active().asked;
  };
  expect(asked({ note: 'openings/vienna' }, 'The Vienna Game')).toBe('Teach me the Vienna Game');
  expect(asked({ opening: 'Vienna Game' }, 'Vienna Game')).toBe('Teach me the Vienna Game');
  expect(asked({ note: 'endgames/lucena' }, 'Winning rook endgames')).toBe('Teach me this: Winning rook endgames');
});
