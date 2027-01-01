import type { Puzzle, PuzzleSet, Walk } from '@/api/types';
import { chatReducer, INITIAL_CHAT_STATE, type ChatState } from '@/features/chat/chatReducer';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import { setApart } from '../board/play/kept';
import { makeShow, startShow, tryMove } from './layers';
import { lineFrom } from './line';
import { freeBoard, newBoard, START_FEN, type Board, type Thread, type Workspace } from './model';
import { move } from './moves';
import { adopt, follow, FORMAT, indexOf, keptThread, mergeOrder, readIndex, readThread, restore } from './persist';
import { engineMove, gameFrom, leadOf, playFen, resign } from './play';
import { actOnPuzzle, gameBoard, playOn, sessionOf, setBoard, setLoaded } from './subjects';
import { makeThread, newWorkspace, startThread } from './threads';
import { walkBoard, walkStep, walkTry } from './walk';

const written = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;
const again = (thread: Thread) => readThread(written(keptThread(thread)))!.thread;
const holding = (board: Board, set: Partial<Thread> = {}) => makeThread('t', 'teal', [board], set);
const boardAgain = (board: Board) => again(holding(board)).boards[0]!;

const game = (): Board => ({
  ...gameBoard('g', { id: '1', outcome: 'lost', color: 'white', opponent: 'example_friend', ended_at: '2026-12-20T10:00:00Z' }),
  line: { ...lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'e7e5' }], 'me'), cursor: 1 },
});
/** A question on its way, with what has come of its answer. */
const ASKING: ChatState = {
  sessionId: 's',
  error: null,
  turn: { status: 'running', startedAt: '2026-12-22T00:00:00Z', assistantId: 'x' },
  items: [
    { kind: 'user', id: 'u', text: 'Why?', createdAt: '2026-12-22T00:00:00Z' },
    { kind: 'assistant', id: 'x', parts: [], createdAt: '2026-12-22T00:00:00Z', status: 'streaming' },
  ],
};

describe('after a reload', () => {
  test('a game, the moves tried in it, a name, a draft and the choices are where they were', () => {
    const choices = { prompt: 'Which?', options: [{ label: 'This', message: 'This one', detail: null, start: null }], at: 'g' };
    const thread = holding({ ...tryMove(game(), 'g8f6'), name: 'Mine' }, { name: 'Lost it', draft: 'why?', choices, used: 5, asked: 'Why?' });
    expect(again(thread)).toEqual(thread);
  });

  test('two boards lie beside each other again, and a thread hangs where it was hung', () => {
    const thread = makeThread('t', 'teal', [game(), freeBoard('b')], { pair: ['b', 'g'], hangs: 7.5 });
    expect(again(thread)).toEqual(thread);
    // One that was kept before there were two, and one that somebody has broken.
    for (const pair of [undefined, 'b', ['b']]) expect(readThread(written({ ...keptThread(thread), pair }))!.thread.pair).toBeNull();
  });

  test('a game against Stockfish keeps its step', () => {
    const board = gameFrom('p', { level: 7, color: 'black' });
    expect(boardAgain(board)).toEqual(board);
  });

  test('a game against Stockfish from before it knew its review finds it on the board beside it', () => {
    const thread = makeThread('t', 'teal', [gameFrom('p', { level: 3, color: 'white' }), game(), gameFrom('q', { level: 3, color: 'white' })]);
    const looked = (stored: object) => readThread(written(stored))!.thread.boards.map(({ subject }) => (subject.kind === 'play' ? subject.looked : undefined));
    expect(looked({ ...keptThread(thread), version: 3 })).toEqual(['1', undefined, null]);
    expect(looked(keptThread(thread))).toEqual([null, undefined, null]);
  });

  test('a game that goes on from a good move in a puzzle knows that this one led to it, also from before that was written down', () => {
    const puzzle = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!;
    const set = { id: 's1', title: '', count: 1, attempted: 0, puzzles: [puzzle] } as unknown as PuzzleSet;
    const opened = actOnPuzzle(setLoaded(setBoard('p', 's1'), set, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
    const weighed = actOnPuzzle(move(opened, 'd5f6', 0), { type: 'weighed', chances: { before: 50, best: 85, after: 60 }, reply: 'g7f6', now: 1 });
    const began = playOn(actOnPuzzle(weighed, { type: 'keep', now: 2 }), 'g');
    const kept = setApart(resign(engineMove(began, playFen(began), 'g7f6', 3)))!;
    expect([began, kept].map((board) => leadOf(boardAgain(board)))).toEqual([1, 1]);
    expect(boardAgain(kept)).toEqual(kept);

    const before = (board: Board) => readThread(written({ ...keptThread(holding({ ...board, subject: { ...board.subject, lead: undefined } as unknown as Board['subject'] })), version: 3 }))!.thread.boards[0]!;
    expect(leadOf(before(began))).toBe(1);
    // Before that the game began after the good move.
    expect(leadOf(before({ ...began, line: { start: playFen(began), moves: [], cursor: 0 } }))).toBe(0);
    expect(leadOf(before(gameFrom('p', { level: 3, color: 'white' })))).toBe(0);
  });

  test('a demonstration waits at its step', () => {
    const show = makeShow({ kind: 'why', title: '1.e4', start: START_FEN, steps: [{ uci: 'e2e4', san: 'e4', says: 'x', attacks: [], cp: 20 }] }, true);
    expect(boardAgain(startShow(game(), { ...show, at: 1 })).show).toEqual({ ...show, at: 1, playing: false });
  });

  test('a half-solved puzzle starts again with what counts against it', () => {
    const puzzle = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!;
    const set = { id: 's1', title: '', count: 1, attempted: 0, puzzles: [puzzle] } as unknown as PuzzleSet;
    const opened = actOnPuzzle(setLoaded(setBoard('p', 's1'), set, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
    const looked = actOnPuzzle(move(opened, 'd5c7', 0), { type: 'weighed', chances: { before: 50, best: 85, after: 20 }, now: 0 });
    const tried = actOnPuzzle(looked, { type: 'taken_back' });
    // What counts against it is kept with the results of the set.
    const half = setLoaded(boardAgain(tried), set, sessionOf(tried)!.progress, 0);
    expect(half.line.moves).toEqual([]);
    expect(half.subject).toMatchObject({ session: { puzzle: { phase: 'intro', mistakes: 1 } } });
  });

  test('a puzzle with moves of its answer played stands where it stood', () => {
    const puzzle = (fixtures as unknown as Puzzle[]).find((one) => one.solution.length > 2)!;
    const set = { id: 's1', title: '', count: 1, attempted: 0, puzzles: [puzzle] } as unknown as PuzzleSet;
    const opened = actOnPuzzle(setLoaded(setBoard('p', 's1'), set, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
    const played = actOnPuzzle(move(opened, puzzle.solution[0]!.uci, 0), { type: 'auto_move_played', now: 0 });
    const half = setLoaded(boardAgain(played), set, sessionOf(played)!.progress, 9000);
    expect(half.line).toEqual(played.line);
    // The time it was closed is not time spent on it.
    expect(half.subject).toMatchObject({ session: { puzzle: { phase: 'solving', ply: 2, startedAt: 9000 } } });
  });

  test('a lesson waits at its step, without the move that was being looked at', () => {
    const board = { id: 'w:1:0', title: '', kind: 'find_move', prompt: 'Which?', fen: START_FEN, moves: [], arrows: [], highlights: [], answers: [], orientation: 'white', caption: '', lead: null, place: null };
    const walk = { id: 'w', title: 'Forks', side: 'white', how: 'together', parts: [], status: 'going', part: '1', step: 0, steps: 1, says: '', board } as unknown as Walk;
    const asked = walkStep(walkBoard('b', walk), walk, { plays: true });
    const back = boardAgain(walkTry(asked, 'e2e4'));
    expect(back.line.moves).toEqual([]);
    expect(back.subject).toMatchObject({ kind: 'walk', walk: { id: 'w' }, trying: null });
  });

  test('the words are read from the server, and only what it does not have is kept', () => {
    const remark = { kind: 'notice', id: 'n', text: 'Now you try.', createdAt: '2026-12-22T00:00:00Z', local: 1 } as const;
    const done = chatReducer(ASKING, { type: 'event', event: { event: 'done', data: {} }, partId: 'p' });
    const thread = holding(freeBoard('a'), { chat: { ...done, items: [...done.items, remark] } });
    expect(keptThread(thread)).toMatchObject({ session: 's', turns: 1, items: [remark], cut: null });
    expect(again(thread)).toMatchObject({ words: 'kept', chat: { sessionId: 's', items: [remark] } });
  });

  test('a question without its whole answer is kept, to look for the answer or to ask again', () => {
    expect(again(holding(freeBoard('a'), { chat: ASKING }))).toMatchObject({ cut: 'u', chat: { turn: { status: 'idle' }, items: [{ id: 'u', local: 0 }] } });
    // The same when the browser ended the stream just before the page went.
    const ended = chatReducer(ASKING, { type: 'stream_closed_early' });
    expect(again(holding(freeBoard('a'), { chat: ended }))).toMatchObject({ cut: 'u', chat: { error: null, items: [{ id: 'u' }] } });
    const refused: ChatState = { ...ASKING, turn: INITIAL_CHAT_STATE.turn, items: ASKING.items.slice(0, 1), error: { kind: 'unreachable', message: 'No server.', retryOf: 'u' } };
    expect(again(holding(freeBoard('a'), { chat: refused })).chat.error).toEqual(refused.error);
  });
});

/**
 * A page that is still open in the version before goes on sending the threads as it knows them. So whoever puts something
 * new in a thread raises FORMAT in persist.ts, and then changes this list.
 */
test('what a thread can hold has a number', () => {
  const all = ['play', 'game', 'puzzles', 'lesson', 'walk', 'ai', 'note'].map((kind) => ({ ...game(), id: kind, subject: { kind, id: 'x' } }));
  const { boards, ...thread } = written(keptThread(readThread({ ...keptThread(holding(game())), boards: all })!.thread)) as Record<string, unknown> & { boards: readonly { subject: { kind: string } }[] };
  const names = (one: object) => Object.keys(one).toSorted().join(' ');
  expect([FORMAT, names(thread), ...new Set(boards.map(names)), ...boards.map(({ subject }) => `${subject.kind}: ${names(subject)}`)]).toEqual([
    4,
    'acted active asked carried changed choices color cut draft error hangs id items name pair session turns unread unshared used version watch',
    'clue drawn id line name opponent orientation retry revealed runs show side subject trial',
    'play: after clock game goal kind label lead looked pasted people resigned takenTo warned warning',
    'game: endedAt id kind moments opponent outcome players ready toSee',
    'puzzles: count done id kind resume session title waits',
    'lesson: branch count done drill id kind name',
    'walk: from going id kind reply title trying walk',
    'ai: id kind mine status title',
    'note: after answer at id kind question text title tries verdict',
  ]);
});

describe('what cannot be read', () => {
  const board = (value: unknown) => readThread({ id: 't', boards: [value] })?.thread.boards[0] ?? null;

  test('is left out, and with nothing left the workspace is fresh', () => {
    for (const bad of [null, 'x', 4, [], {}, { id: 'a' }, { id: 'a', subject: { kind: 'chess960' }, line: game().line }, { ...game(), line: { start: 'nonsense', moves: [] } }]) {
      expect(board(bad)).toBeNull();
      expect(readThread(bad)).toBeNull();
    }
    expect(readIndex({ version: 9, order: ['a'] })).toBeNull();
    expect(restore(readIndex({ version: 2, order: ['a'] }), [], { thread: 'fresh', board: 'b' }, 7).active).toBe('fresh');
  });

  test('is its fallback, field by field', () => {
    const odd = { ...game(), side: 'green', opponent: 11, show: { steps: 'x' }, trial: 'yes', drawn: 3 };
    expect(board(odd)).toMatchObject({ side: 'white', opponent: 'near', show: null, trial: null, drawn: null });
    const thread = readThread({ id: 't', boards: [odd], color: 'gold', draft: 4, choices: { options: [{}] }, items: [{ kind: 'user' }, 3], active: 'gone' })!.thread;
    expect(thread).toMatchObject({ draft: '', choices: null, active: 'g', words: 'here', chat: { items: [] } });
  });

  test('is left out of what was said, and the rest of the talk is there', () => {
    const said = { kind: 'assistant', id: 'a', createdAt: '2026-12-22T00:00:00Z', status: 'done', local: 0 };
    const words = { kind: 'text', id: 't', text: 'Look here.' };
    // A field of a board that an earlier build did not have.
    const event = { id: 'e', fen: START_FEN, moves: [], answers: [], arrows: [], highlights: [] };
    const stored = { ...keptThread(holding(game())), items: [{ ...said, parts: [{ kind: 'board', id: 'b', event }, words] }, { ...said, id: 'c', parts: [{ kind: 'board', id: 'b' }] }] };
    expect(readThread(written(stored))!.thread.chat.items).toEqual([{ ...said, parts: [words] }]);
  });

  test('moves that are not legal end the line, and the cursor stays inside it', () => {
    const line = { start: START_FEN, moves: [{ uci: 'e2e4' }, { uci: 'e2e4' }, { uci: '?' }], cursor: 40 };
    expect(board({ ...game(), line })!.line).toMatchObject({ cursor: 1, moves: [{ san: 'e4' }] });
  });
});

describe('two windows', () => {
  const nothing = () => EMPTY_PROGRESS;
  const FRESH = { thread: 'z', board: 'z-b' };
  const plain = (id: string) => makeThread(id, 'teal', [gameBoard(`${id}-b`, { id, outcome: 'won', color: 'white', opponent: 'example_friend', ended_at: '' })]);
  const row = (...ids: string[]): Workspace =>
    ids.reduce((space, id, at) => startThread(space, id, { boards: plain(id).boards, active: `${id}-b` }, at), newWorkspace(ids[0]!, 'x', 0));

  test('a window saves its order with the threads the other has opened', () => {
    expect(mergeOrder(['a', 'b'], ['a'], ['a', 'c'])).toEqual(['a', 'b', 'c']);
    expect(mergeOrder(['a'], ['a', 'b'], ['a', 'b'])).toEqual(['a']);
  });

  test('a window follows what the other opens and deletes, and keeps the thread on show', () => {
    const space = row('a', 'b', 'c');
    const next = follow(space, ['a', 'b', 'c'], ['a', 'd'], plain);
    expect(next.threads.map((thread) => thread.id)).toEqual(['a', 'c', 'd']);
    expect(follow(space, ['a', 'b', 'c'], ['a', 'b', 'c'], plain)).toBe(space);
  });

  test('each window opens on its own thread, and a new one on the thread used last', () => {
    const space = row('a', 'b');
    const index = indexOf(space);
    expect(restore(index, space.threads, FRESH, 9).active).toBe('b');
    expect(restore(index, space.threads, FRESH, 9, 'a').active).toBe('a');
    expect(restore({ ...index, active: 'gone' }, space.threads, FRESH, 9, 'gone too').active).toBe('b');
  });

  test('an answer that is read here is not written over', () => {
    const mine = holding(freeBoard('a'), { chat: ASKING });
    const theirs = holding(freeBoard('a', { orientation: 'black' }), { draft: 'x' });
    const next = adopt(mine, { thread: theirs, turns: 0 }, nothing);
    expect(next).toMatchObject({ draft: 'x', words: 'here', boards: [{ orientation: 'black' }] });
    expect(next.chat).toBe(mine.chat);
  });

  test('a conversation that went on there is read again, and a lesson plays in one window only', () => {
    const mine = holding(freeBoard('a'), { chat: { ...ASKING, turn: INITIAL_CHAT_STATE.turn } });
    const further = readThread({ ...(written(keptThread(mine)) as object), turns: 2 })!;
    expect(adopt(mine, further, nothing).words).toBe('kept');
    const playing = newBoard('l', { kind: 'walk', id: 'w', title: 'Forks', walk: null, from: 0, going: true, trying: null, reply: null });
    expect(adopt(holding(playing), { thread: holding(playing), turns: 0 }, nothing).boards[0]!.subject).toMatchObject({ going: false });
  });
});
