import type { LessonSummary, NoteSummary, Path, PathStep, WalkSummary } from '@/api/types';

import { rankOf } from '../encyclopedia/shelf';
import { beginWords, firstLessons, howFar, inPairs, leadOf, lessonWords, lineToDrill, lineWord, metIn, offersFrom, shelfOf, stepsShown, stepWord, walksOn, walkWords, whereStopped } from './shelf';

const PARTS = [
  { id: 'moves', name: 'The moves', steps: 7, done: false },
  { id: 'next', name: 'What comes next', steps: null, done: false },
  { id: 'trap', name: 'A trap', steps: null, done: false },
];
const walk = (set: Partial<WalkSummary> = {}) =>
  ({ id: 'w1', title: 'The Alien Gambit', opening: { name: 'Caro-Kann Defense: Alien Gambit', eco: 'B15' }, note: 'openings/alien-gambit', side: 'white', parts: PARTS, part: 'moves', step: 6, steps: 7, status: 'going', ...set }) as WalkSummary;
const step = (set: Partial<PathStep> = {}) =>
  ({ id: 'fork', title: 'Two at once', can: 'Attack two things.', minutes: 10, state: 'open', skipped: false, why: '18 of your last 60 games had a fork.', progress: null, next: 0, do: [{ kind: 'walk', label: 'The lesson: Forks', done: false, start: { note: 'tactics/fork', how: 'together' } }], notes: [], board: null, ...set }) as PathStep;
const path = (steps: readonly PathStep[], now: string | null = steps[0]?.id ?? null) => ({ level: 'club', kind: 'path', title: 'What costs you most', says: 'There are 3 steps.', now, taught: [], steps }) as Path;
const note = (id: string, title: string, level: NoteSummary['level'] = 'beginner', has_board = true): NoteSummary => ({ id, topic: id.split('/')[0]!, title, about: `About ${title}.`, level, has_board, board: null });
const due = { lesson_id: 'l1', title: 'The Vienna Gambit', line_id: 'b', name: 'Main line', last_at: '', last_mistakes: 1 } as never;

test('where a lesson was left is said in words', () => {
  expect(whereStopped(walk())).toBe('You stopped in the first of its three parts, the moves.');
  expect(whereStopped(walk({ status: 'part_done' }))).toBe('You finished the first of its three parts, the moves.');
  expect(whereStopped(walk({ parts: PARTS.slice(0, 2), part: 'next' }))).toBe('You stopped in the second of its two parts, what comes next.');
  const did = (...ids: string[]) => PARTS.map((part) => ({ ...part, done: ids.includes(part.id) }));
  expect(whereStopped(walk({ parts: did('moves'), status: 'part_done' }))).toBe('You finished the first of its three parts, the moves.');
  // Taken in another order, a number in a row would say something else than how many are done.
  expect(whereStopped(walk({ parts: did('moves', 'trap'), status: 'part_done' }))).toBe('You finished the moves, and 2 of its 3 parts are done.');
  expect(whereStopped(walk({ parts: did('trap'), part: 'next' }))).toBe('You stopped in the second of its three parts, what comes next.');
  expect(whereStopped(walk({ parts: PARTS.slice(0, 1), step: 2 }))).toBe('You stopped at step 2 of 7.');
  expect(whereStopped(walk({ parts: PARTS.slice(0, 1), step: 1, steps: 1 }))).toBe('You stopped at its first step.');
});

test('what was left half way comes first, then the path, then lines that are due', () => {
  const all = { walks: [walk({ id: 'w0', status: 'done' }), walk()], path: path([step()]), due: [due] };
  expect(leadOf(all)).toMatchObject({ kind: 'walk', walk: { id: 'w1' }, title: 'Carry on with the Alien Gambit.' });
  expect(leadOf({ ...all, walks: [] })).toMatchObject({ kind: 'step', title: 'Next: two at once.', about: '18 of your last 60 games had a fork. It takes about 10 minutes.' });
  expect(leadOf({ ...all, walks: [], path: path([step()], null) })).toMatchObject({ kind: 'due', title: 'One line is due.' });
  expect(leadOf({ walks: [], path: path([step()], null), due: [] })).toEqual({ kind: 'none', title: 'What costs you most', about: 'There are 3 steps.' });
  expect(leadOf({ walks: [], path: null, due: [] }).kind).toBe('none');
});

test('a question stays a question, and a step that slipped is said to be there again', () => {
  expect(leadOf({ walks: [], path: path([step({ title: 'What does their move do?', state: 'shaky', progress: 'You knew it, and the last two went wrong.' })]), due: [] })).toMatchObject({
    title: 'Once more: what does their move do?',
    about: 'You knew it, and the last two went wrong. It takes about 10 minutes.',
  });
});

test('a step where enough was done for today is not offered', () => {
  expect(leadOf({ walks: [], path: path([step({ next: null })]), due: [] }).kind).toBe('none');
});

test('what a step begins with is on its button', () => {
  expect(beginWords(step().do[0]!)).toBe('Start the lesson');
  expect(beginWords({ ...step().do[0]!, done: true })).toBe('Do the lesson again');
  expect(beginWords({ kind: 'walk', label: '3 boards without help', done: false, start: { step: 'rook', how: 'you_play' } })).toBe('Try it without help');
});

test('a step has one word', () => {
  expect(stepWord(step(), 'fork')).toBe('Next');
  expect(stepWord(step({ skipped: true }), 'fork')).toBe('Skipped');
  expect(stepWord(step({ state: 'known' }), null)).toBe('Known');
  expect(stepWord(step(), null)).toBeUndefined();
});

test('a few steps are shown from the next one on, and never fewer than fit', () => {
  const steps = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, index) => step({ id, state: index < 2 ? 'known' : 'open' }));
  const ids = (now: string | null, all = false) => stepsShown(path(steps, now), all).map((one) => one.id).join('');
  expect(ids('b')).toBe('bcde');
  expect(ids('g')).toBe('defg');
  expect(ids(null)).toBe('abcd');
  expect(ids('b', true)).toBe('abcdefg');
  expect(stepsShown(path(steps.slice(0, 5), 'c'), false)).toHaveLength(5);
  expect(howFar(path(steps))).toBe('2 of 7 known');
  expect(howFar(path([step()]))).toBeNull();
});

test('the first lessons are the six pieces and two more, and the first that is not done is next', () => {
  const notes = [note('first-steps/1-pawn', 'The pawn'), note('first-steps/2-rook', 'The rook'), note('first-steps/7-check-and-mate', 'Check, checkmate and stalemate')];
  const first = firstLessons(notes, { ...path([step()]), taught: ['first-steps/1-pawn'] }, []);
  expect(first.map(({ name, piece, done, next }) => [name, piece, done, next])).toEqual([
    ['Pawn', 'P', true, false],
    ['Rook', 'R', false, true],
    ['Check, checkmate and stalemate', null, false, false],
  ]);
  expect(first[2]!.about).toBe('How a game ends');
  // Somebody whose path is about something else is not pointed at the pawn.
  expect(firstLessons(notes, path([step()]), []).some((one) => one.next)).toBe(false);
});

describe('a path that begins with the pieces', () => {
  const lesson = (id: string, note: string) => step({ id, do: [{ kind: 'walk', label: '', done: false, start: { note, how: 'together' } }] });
  const notes = [note('first-steps/1-pawn', 'The pawn'), note('first-steps/3-bishop', 'The bishop'), note('first-steps/4-queen', 'The queen')];
  const both = step({ id: 'bishop-queen', do: [...lesson('', notes[1]!.id).do, ...lesson('', notes[2]!.id).do] });
  const at = (now: string | null, ...taught: string[]) => ({ ...path([lesson('pawn', notes[0]!.id), both, step({ id: 'mate' }), step({ id: 'game' })], now), level: 'new', taught }) as Path;
  const next = (...from: Parameters<typeof at>) => firstLessons(notes, at(...from), []).filter((one) => one.next).map((one) => one.name);

  test('has them in a row, and only what follows as steps', () => {
    const now = at('pawn');
    expect(stepsShown(now, false, firstLessons(notes, now, [])).map((one) => one.id)).toEqual(['mate', 'game']);
    expect(stepsShown(now, true, firstLessons(notes, now, []))).toHaveLength(4);
  });

  test('points at the piece whose step it is at, also when only its boards or its game are left', () => {
    expect(next('pawn')).toEqual(['Pawn']);
    expect(next('pawn', notes[0]!.id)).toEqual(['Pawn']);
    expect(next('bishop-queen', notes[0]!.id, notes[1]!.id)).toEqual(['Queen']);
    expect(next('mate')).toEqual([]);
  });

  test('points at what was left half way before that, as the head of the page does', () => {
    const left = (id: string) => firstLessons(notes, at('pawn'), [walk({ note: id, status: 'going' })]).filter((one) => one.next).map((one) => one.name);
    expect(left(notes[2]!.id)).toEqual(['Queen']);
    expect(left('openings/vienna')).toEqual([]);
  });
});

test('a game that is next says what it is', () => {
  const todo = { kind: 'play', label: 'Pawns only: be the first to make a queen', done: false, start: {} } as unknown as PathStep['do'][number];
  expect(leadOf({ walks: [], path: path([step({ title: 'The pawn, and a first game', progress: 'The lesson is done.', do: [todo] })]), due: [] })).toMatchObject({ title: 'Next: the pawn, and a first game.', about: 'Pawns only: be the first to make a queen. It takes about 10 minutes.' });
});

test('each lesson is on one shelf, once, and says how far it is', () => {
  expect(shelfOf(walk())).toBe('openings');
  expect(shelfOf({ opening: null, note: 'endgames/lucena' })).toBe('endgames');
  expect(shelfOf({ opening: null, note: 'first-steps/1-pawn' })).toBeNull();
  expect(shelfOf({ opening: null, note: null })).toBe('ideas');
  expect(walksOn('openings', [walk(), walk({ id: 'w2', status: 'done' }), walk({ id: 'w3', opening: null, note: 'endgames/lucena' })]).map((one) => one.id)).toEqual(['w1']);
  expect(walkWords(walk())).toEqual({ detail: 'The lesson, White', end: 'Started' });
  expect(walkWords(walk({ parts: PARTS.map((part, index) => ({ ...part, done: index > 0 })) }))).toEqual({ detail: 'The lesson, White, 2 of 3 parts done', end: 'Started' });
  expect(walkWords(walk({ status: 'done' }))).toEqual({ detail: 'The lesson, White', end: 'Done' });
  expect(lessonWords({ id: 'l1', side: 'black', line_count: 5, drilled_lines: 2 } as never, [due])).toEqual({ detail: 'From memory, Black, 2 of 5 lines played', end: 'Due' });
});

test('the lines of an opening to play from memory stand behind its lesson', () => {
  const lines = (id: string, name: string, side = 'white') => ({ id, side, opening: { name, eco: '' } }) as unknown as LessonSummary;
  const all = [lines('l1', 'Vienna Game'), lines('l2', walk().opening!.name, 'black'), lines('l3', walk().opening!.name)];
  expect(inPairs([walk({ id: 'w0', opening: null }), walk()], all).map((one) => one.id)).toEqual(['w0', 'w1', 'l3', 'l1', 'l2']);
});

test('an opening is met under its own name or as a variation of another', () => {
  const games = [{ opening: 'Caro-Kann Defense: Advance Variation' }, { opening: 'Vienna Game: Vienna Gambit' }, { opening: null }];
  expect(metIn('The Caro-Kann Defence', games)).toBe(1);
  expect(metIn('The Vienna Gambit', games)).toBe(1);
  expect(metIn('The Sicilian Defence', games)).toBe(0);
});

test('something new is what the player meets, then what the path teaches, then what suits them', () => {
  const notes = [
    note('openings/principles', 'Opening principles', 'beginner', false),
    note('openings/four-knights', 'The Four Knights Game'),
    note('openings/bird', "Bird's Opening", 'improver'),
    note('openings/caro-kann', 'The Caro-Kann Defence', 'improver'),
    note('openings/italian', 'The Italian Game'),
    note('openings/marshall', 'The Marshall Attack', 'expert'),
  ];
  const taught = path([step({ do: [{ kind: 'walk', label: '', done: false, start: { opening: 'Italian Game', how: 'together' } }] })]);
  const games = [{ opening: 'Caro-Kann Defense' }, { opening: 'Caro-Kann Defense: Exchange Variation' }, { opening: "Bird's Opening" }];
  const names = (set: object) => offersFrom(notes, { rank: rankOf('beginner'), walks: [], ...set }).map((one) => one.note.id.split('/')[1]);
  expect(names({ path: taught, games })).toEqual(['caro-kann', 'italian', 'four-knights']);
  expect(offersFrom(notes, { rank: rankOf('beginner'), walks: [], games })[0]!.detail).toBe('In 2 of your last 3 games');
  expect(names({ walks: [walk({ note: 'openings/italian' })] })).toEqual(['four-knights', 'bird', 'caro-kann']);
  expect(names({ lessons: [{ opening: { name: 'Italian Game', eco: 'C50' } }] })).not.toContain('italian');
  expect(offersFrom(notes, { rank: rankOf('strong'), walks: [] })[0]!.note.id).toBe('openings/marshall');
});

test('a line that is due is drilled first, then a new one, then the one with the most slips', () => {
  const [a, b, c] = [{ id: 'a', drills: 1, last_mistakes: 1 }, { id: 'b', drills: 2, last_mistakes: 3 }, { id: 'c', drills: 0, last_mistakes: null }];
  expect(lineToDrill([a, b, c], [due])).toBe(b);
  expect(lineToDrill([a, b, c], [])).toBe(c);
  expect(lineToDrill([a, b], [])).toBe(b);
  expect(lineToDrill([{ id: 'a', drills: 1, last_mistakes: 0 }], [])).toBeNull();
  expect([a, b, c].map((line) => lineWord(line, [due]))).toEqual(['1 slip', 'Due', 'New']);
  expect(lineWord({ id: 'd', drills: 1, last_mistakes: 0 }, [])).toBe('Known');
});
