/** What the page of lessons shows on its board goes on in a thread, with the words of its step. */
import { api, ApiError } from '@/api/client';
import type { LessonLine, Lesson, Walk } from '@/api/types';

import { drillOf } from '../store/subjects';
import { START_FEN } from '../store/model';
import { canMove } from '../store/moves';
import { lineFrom, shownFen } from '../store/line';
import { stripOf } from '../store/status';
import { hideToast } from '../toast';
import { walkBoard, walkStep } from '../store/walk';
import { workspace } from '../store/workspace';
import { drillLesson, goOn, lookAt, teach, visit } from './actions';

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

test('what is asked for reads as a sentence, whatever the title is', () => {
  const asked = (...what: Parameters<typeof teach>) => {
    teach(...what);
    return workspace.active().asked;
  };
  expect(asked({ note: 'openings/vienna' }, 'The Vienna Game')).toBe('Teach me the Vienna Game');
  expect(asked({ opening: 'Vienna Game' }, 'Vienna Game')).toBe('Teach me the Vienna Game');
  expect(asked({ note: 'endgames/lucena' }, 'Winning rook endgames')).toBe('Teach me this: Winning rook endgames');
});
