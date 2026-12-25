/** A lesson on the board, from its first step to its last, and what a hand on the board does to it. */
import type { BoardEvent, BoardState, Walk, WalkHow, WalkReply } from '@/api/types';
import { INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';

import { boardForCoach } from './forCoach';
import { goingOf, goOnOne } from './going';
import { startTrial } from './layers';
import { go, hold, lineFrom, shownFen } from './line';
import { freeBoard, START_FEN, type Board } from './model';
import { move } from './moves';
import { stripOf } from './status';
import { makeThread } from './threads';
import { chatHere, choicesHere, choicesNow, followsOf, phaseOf, walkBoard, walkGoing, walkHelped, walkOf, walkOfEvent, walkQuestion, walkStep, walkTried } from './walk';
import { sayWords } from './words';

const PLAYING = { plays: true };
const fenAfter = (...ucis: string[]) => lineFrom(START_FEN, ucis.map((uci) => ({ uci })), 'coach').moves.at(-1)!.fen;
const told = (...ucis: string[]) => lineFrom(START_FEN, ucis.map((uci) => ({ uci })), 'coach').moves.map(({ uci, san }) => ({ uci, san, note: `About ${san}` }));

const event = (id: string, set: Partial<BoardEvent>): BoardEvent => ({
  id,
  kind: 'line',
  fen: START_FEN,
  orientation: 'white',
  caption: '',
  arrows: [],
  highlights: [],
  moves: [],
  prompt: null,
  answers: [],
  answer_kind: null,
  lead: null,
  ...set,
});
const lesson = (board: BoardEvent, set: Partial<Walk> = {}): Walk => ({
  id: 'w',
  title: 'The Italian Game',
  opening: { name: 'Italian Game', eco: 'C50' },
  note: null,
  side: 'white',
  how: 'together',
  parts: [{ id: '1', name: 'The main line', steps: 3, done: false }],
  part: '1',
  step: 1,
  steps: 3,
  status: 'going',
  says: 'White takes the centre.',
  board,
  choices: null,
  updated_at: '2026-12-24T00:00:00Z',
  ...set,
});

const MOVES = lesson(event('w:1:1', { moves: told('e2e4', 'e7e5') }));
const QUESTION = lesson(
  event('w:1:2', { kind: 'find_move', fen: fenAfter('e2e4', 'e7e5'), prompt: 'What attacks the pawn?', answers: [{ uci: 'g1f3', san: 'Nf3', cp: 30 } as unknown as BoardEvent['answers'][number]] }),
  { step: 2 },
);
const reply = (result: WalkReply['result'], set: Partial<WalkReply> = {}): WalkReply => ({ result, says: '', line: [], arrows: [], highlights: [], tries: 1, choices: null, ...set });

const begun = (walk = MOVES, { plays } = PLAYING) => walkStep(walkBoard('b', walk), walk, { plays });
/** Lets it go on by itself until it waits for something. */
function run(board: Board): Board {
  let now = board;
  for (let guard = 0; guard < 20; guard += 1) {
    if (goingOf(now, 'normal')?.does !== 'move') return now;
    now = goOnOne(now);
  }
  throw new Error('It never stops.');
}
const sans = (board: Board) => board.line.moves.map((one) => one.san);

describe('a step', () => {
  test('is played one move after another, and then waits for the player', () => {
    const board = begun();
    expect([phaseOf(board), board.line.cursor]).toEqual(['showing', 0]);
    const shown = run(board);
    expect([phaseOf(shown), sans(shown), shown.line.cursor]).toEqual(['waiting', ['e4', 'e5'], 2]);
    expect(goingOf(shown, 'normal')).toBeNull();
  });

  test('goes on from the one before it on the same line, so that all of it can be looked back over', () => {
    const next = walkStep(run(begun()), lesson(event('w:1:3', { fen: fenAfter('e2e4', 'e7e5'), moves: [{ uci: 'g1f3', san: 'Nf3', note: null }] }), { step: 3 }), PLAYING);
    expect([sans(next), next.line.cursor]).toEqual([['e4', 'e5', 'Nf3'], 2]);
    const back = walkStep(run(next), MOVES, PLAYING);
    expect([sans(back), back.line.cursor]).toEqual([['e4', 'e5'], 0]);
  });

  test('that is on the board already stays as it is, unless it is to be seen again', () => {
    const shown = run(begun());
    expect(walkStep(shown, MOVES, PLAYING).line).toBe(shown.line);
    expect(walkStep(shown, MOVES, { plays: true, again: true }).line.cursor).toBe(0);
  });

  test('of another lesson does not touch it', () => {
    const board = begun();
    expect(walkStep(board, lesson(MOVES.board, { id: 'other' }), PLAYING)).toBe(board);
  });

  test('that arrives while nobody looks stands at its end', () => {
    expect(begun(MOVES, { plays: false }).line.cursor).toBe(2);
  });
});

describe('a hand on the board', () => {
  test('stops the coach, and what was tried leads back to the same step', () => {
    const half = goOnOne(begun());
    const tried = move(half, 'c7c5', 0);
    expect(tried.trial!.line.moves.map((one) => one.san)).toEqual(['c5']);
    expect(goingOf(tried, 'normal')).toBeNull();
    const back = { ...tried, trial: null };
    expect([phaseOf(back), back.line.cursor]).toEqual(['paused', 1]);
    expect(phaseOf(run(walkGoing(back)))).toBe('waiting');
  });

  test('on the arrows stops it too', () => {
    expect(phaseOf(go(goOnOne(begun()), 0))).toBe('paused');
    expect(phaseOf(hold(goOnOne(begun())))).toBe('paused');
  });
});

describe('a question', () => {
  const asked = () => walkStep(run(begun()), QUESTION, PLAYING);

  test('waits for the move, and says what it asks', () => {
    expect([phaseOf(asked()), walkQuestion(asked()), goingOf(asked(), 'fast')]).toEqual(['asking', 'What attacks the pawn?', null]);
  });

  test('keeps the right move on the board, and takes any other back', () => {
    const right = move(asked(), 'g1f3', 0);
    expect([phaseOf(right), sans(right)]).toEqual(['looking', ['e4', 'e5', 'Nf3']]);
    const found = walkTried(right, 'g1f3', reply('right'));
    expect([phaseOf(found), sans(found).at(-1)]).toEqual(['answered', 'Nf3']);
    const wrong = walkTried(move(asked(), 'a2a3', 0), 'a2a3', reply('wrong', { highlights: ['e5'] }));
    expect([phaseOf(wrong), sans(wrong)]).toEqual(['asking', ['e4', 'e5']]);
    expect(wrong.clue).toEqual({ fen: shownFen(asked()), arrows: [], squares: ['e5'] });
  });

  test('marks the position after the right move, also when the player looks back while it is being judged', () => {
    const back = go(move(asked(), 'g1f3', 0), 1);
    expect(back.line.cursor).toBe(1);
    expect(walkTried(back, 'g1f3', reply('right', { highlights: ['e5'] })).clue).toMatchObject({ fen: fenAfter('e2e4', 'e7e5', 'g1f3'), squares: ['e5'] });
  });

  test('hears nothing of a move that was taken back in the meantime', () => {
    const board = asked();
    expect(walkTried(board, 'g1f3', reply('right'))).toBe(board);
  });

  test('gives a clue without the move, and shows the move when it is asked to', () => {
    const helped = walkHelped(asked(), reply('clue', { highlights: ['g1'] }));
    expect([phaseOf(helped), helped.clue?.squares]).toEqual(['asking', ['g1']]);
    const line = [{ uci: 'g1f3', san: 'Nf3', says: 'It attacks e5.' }] as unknown as WalkReply['line'];
    const shown = walkHelped(asked(), reply('shown', { line }));
    expect([phaseOf(shown), phaseOf(run(shown)), run(shown).line.moves.at(-1)!.note]).toEqual(['showing', 'answered', 'It attacks e5.']);
  });
});

describe('the pace', () => {
  const at = (how: WalkHow) => run(begun(lesson(MOVES.board, { how })));

  test('is the coach\'s own only when the player watches', () => {
    expect([goingOf(at('together'), 'normal'), goingOf(at('you_play'), 'normal')]).toEqual([null, null]);
    expect(goingOf(at('watch'), 'normal')).toMatchObject({ does: 'next', ms: 2000 });
    expect(goingOf(at('watch'), 'slow')).toMatchObject({ ms: 3000 });
  });

  test('can be stopped between two steps, and stops by itself where there is something to choose', () => {
    expect([phaseOf(at('watch')), phaseOf(hold(at('watch'))), goingOf(hold(at('watch')), 'normal')]).toEqual(['showing', 'waiting', null]);
    const end = run(begun(lesson(MOVES.board, { how: 'watch', choices: { prompt: 'What next?', options: [] } })));
    expect([phaseOf(end), goingOf(end, 'normal')]).toEqual(['waiting', null]);
  });

  test('goes on by itself after a move the player found, in a lesson they play', () => {
    const found = (how: WalkHow) => walkTried(move(walkStep(at(how), { ...QUESTION, how }, PLAYING), 'g1f3', 0), 'g1f3', reply('right'));
    expect(goingOf(found('you_play'), 'normal')).toMatchObject({ does: 'next' });
    expect(goingOf(found('together'), 'normal')).toBeNull();
  });

  test.each([['of the first steps', 'first-steps/1-pawn'], ['of a step of the path', null]])('tells the rest of what happened by itself in a lesson %s', (_, note) => {
    const first = { ...QUESTION, note, opening: null };
    const found = walkTried(move(walkStep(run(begun(lesson(MOVES.board, { note, opening: null }))), first, PLAYING), 'g1f3', 0), 'g1f3', reply('right'));
    expect(goingOf(found, 'normal')).toMatchObject({ does: 'next' });
  });
});

test('the coach\'s own step in an answer is the lesson, until the rest of it has been read', () => {
  const said: BoardEvent = { ...MOVES.board, walk: { id: 'w', title: 'The Italian Game', how: 'watch', part: '1', part_name: 'The main line', step: 1, steps: 3, status: 'going' } };
  expect(walkOfEvent(said, null)).toMatchObject({ id: 'w', how: 'watch', parts: [{ id: '1', name: 'The main line', steps: 3 }], board: { id: 'w:1:1' } });
  expect(walkOfEvent(said, MOVES)!.parts).toBe(MOVES.parts);
  expect(walkOfEvent(MOVES.board, null)).toBeNull();
});

test('the lesson of a thread is the one on show, or the last that is not over', () => {
  const [first, second] = [begun(), { ...begun(), id: 'c' }];
  const over = { ...begun(lesson(MOVES.board, { status: 'done' }), { plays: false }), id: 'd' };
  const thread = makeThread('t', 'teal', [first, second, over]);
  expect(walkOf(thread)?.id).toBe('b');
  expect(walkOf({ ...thread, active: 'd' })?.id).toBe('c');
});

test('the coach is told of a lesson that is over while it is on show, because what is pressed at its end answers it', () => {
  const over = begun(lesson(MOVES.board, { status: 'done' }), { plays: false });
  expect(boardForCoach(over, makeThread('t', 'teal', [over])).walk).toEqual({ id: 'w' });
  const free = freeBoard('f');
  expect(boardForCoach(free, { ...makeThread('t', 'teal', [over, free]), active: 'f' }).walk).toBeNull();
});

test('a lesson that waits says so in its thread, and where it was left on a page', () => {
  expect(stripOf(run(begun())).left).toBe('Go on when you like.');
  expect(stripOf(run(begun()), { left: true }).left).toBe('Where you stopped');
  expect(stripOf(begun(QUESTION, { plays: false }), { left: true }).left).toBe('Your move. What attacks the pawn?');
});

test.each([
  ['Next: check, checkmate and stalemate', 'Next lesson'],
  ['Next step: tactics', 'Next step'],
  ['What comes next?', 'What comes next?'],
  ['Practise its lines from memory', 'Practise its lines'],
  ['Play on from here', 'Play on from here'],
])('after a lesson the bar offers "%s" as "%s"', (label, button) =>
  expect(followsOf({ prompt: null, options: [{ label, message: label, detail: null, start: null }] })).toBe(button));

describe('beside another board of the thread', () => {
  const clue = { prompt: null, options: [{ label: 'Give me a clue', message: 'Give me a clue', detail: null, start: null }], at: 'puzzle' };
  const mine = { kind: 'user', id: 'u', text: 'Hello', createdAt: '' } as const;
  const remark = { ...sayWords('s', 'Shall I give you a clue?', ''), board: {} as BoardState };
  const thread = makeThread('t', 'teal', [freeBoard('puzzle'), freeBoard('pasted')], { choices: clue, chat: { ...INITIAL_CHAT_STATE, items: [mine, remark] } });

  test('what the coach has offered for a puzzle waits, with the question, and is there again with the puzzle', () => {
    const away = { ...thread, active: 'pasted' };
    expect([choicesNow(thread), chatHere(thread)]).toEqual([clue, thread.chat]);
    expect(choicesHere(away)).toBeNull();
    expect(chatHere(away).items).toEqual([mine]);
  });

  test('it stays while the puzzle lies beside the other one', () => {
    expect(choicesHere({ ...thread, active: 'pasted', pair: ['puzzle', 'pasted'] })).toBe(clue);
  });

  test('an answer to a question of the player stays whatever is on the board', () => {
    const { at: _, ...choices } = clue;
    expect(choicesHere({ ...thread, active: 'pasted', choices })).toBe(choices);
    const answer = sayWords('a', 'It is a fork.', '');
    expect(chatHere({ ...thread, active: 'pasted', chat: { ...thread.chat, items: [mine, answer] } }).items).toEqual([mine, answer]);
  });
});

test('nothing can be pressed while the step is still being played', () => {
  const choices = { prompt: null, options: [{ label: 'Go on', message: 'Go on', detail: null, start: null }] };
  const thread = makeThread('t', 'teal', [begun()], { choices });
  expect(choicesNow(thread)).toBeNull();
  expect(choicesNow({ ...thread, boards: [run(begun())] })).toBe(choices);
  expect(choicesNow({ ...thread, boards: [startTrial(begun())] })).toBe(choices);
});
