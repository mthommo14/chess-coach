import type { ChatSummary } from '@/api/types';
import { INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';

import { makeShow } from './layers';
import { lineFrom } from './line';
import { freeBoard, START_FEN, type Board, type Thread } from './model';
import { move } from './moves';
import { aboutOf, boardNames, cut, laidName, NEW_THREAD, rowsOf, sheetName, shortOpening, stateOf, tabName, tabNames, titleAway, titleOf } from './names';
import { engineMove, gameFrom, playFen, positionBoard, resign } from './play';
import { aiBoard, gameBoard, lessonBoard, setBoard } from './subjects';
import { makeThread, newWorkspace } from './threads';
import { walkBoard } from './walk';

const thread = (board: Board, set: Partial<Thread> = {}) => makeThread('t', 'blue', [board], set);
const game = () => gameBoard('g', { id: '1', outcome: 'lost', color: 'white', opponent: 'example_friend', ended_at: '2026-12-20T10:00:00Z' });
const about = <K extends Board['subject']['kind']>(board: Board, set: Partial<Extract<Board['subject'], { kind: K }>>): Board => ({ ...board, subject: { ...board.subject, ...set } as Board['subject'] });
const NOW = new Date('2026-12-24T10:00:00Z');

describe('names', () => {
  test('of boards say what is on them, and the second of a name is numbered', () => {
    const lesson = lessonBoard('c', { id: 'l', opening: { name: 'Ponziani Opening' } });
    expect(boardNames([freeBoard('a'), freeBoard('b'), game(), lesson])).toEqual(['Board', 'Board 2', 'Lost to example_friend', 'Ponziani']);
    expect(shortOpening('Caro-Kann Defense: Advance Variation')).toBe('Caro-Kann');
  });

  describe('that speak of a move', () => {
    /** Laid by the coach for a line that begins after 1.e4 e5. */
    const begun = lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'e7e5' }], 'coach').moves[1]!.fen;
    const laid = (id: string, name: string, moves: string): Board => positionBoard(id, begun, { name, line: lineFrom(begun, moves.split(' ').map((uci) => ({ uci })), 'coach') });
    const shows = (board: Board, title: string, moves: string): Board => {
      const { moves: played } = lineFrom(begun, moves.split(' ').map((uci) => ({ uci })), 'coach');
      return { ...board, show: makeShow({ kind: 'line', title, ask: null, start: begun, steps: played.map(({ uci, san, fen }) => ({ uci, san, fen, says: '', attacks: [], cp: null })) }, false) };
    };

    test('stay as long as that move is on the board, whichever of the two moves in the name it is', () => {
      const board = laid('a', "Stockfish's 2.Nf3 in place of 2.Bc4", 'g1f3 b8c6');
      expect(boardNames([board])).toEqual(["Stockfish's 2.Nf3 in place of 2.Bc4"]);
      expect(boardNames([shows(board, '', 'g1f3 b8c6')])).toEqual(["Stockfish's 2.Nf3 in place of 2.Bc4"]);
      expect(boardNames([laid('a', '2.Bc4 instead of 2.Nf3', 'f1c4')])).toEqual(['2.Bc4 instead of 2.Nf3']);
    });

    test('become those of the line that the board shows instead', () => {
      // The name speaks of 2.Bc4 as well, but the board was laid for the other.
      expect(boardNames([shows(laid('a', "Stockfish's 2.Nf3 in place of 2.Bc4", 'g1f3 b8c6'), '2.Bc4 loses a pawn', 'f1c4')])).toEqual(['2.Bc4 loses a pawn']);
      const board = laid('a', "Stockfish's 2.Nf3", 'g1f3 b8c6');
      expect(boardNames([shows(board, 'The game with 2.Bc4', 'f1c4 b8c6')])).toEqual(['The game with 2.Bc4']);
      expect(boardNames([laid('a', "Stockfish's 2.Nf3", 'f1c4 b8c6')])).toEqual(['2.Bc4']);
    });

    test('say how two of them differ, and never end in a bare number', () => {
      const name = "Stockfish's 2.Nf3";
      expect(boardNames([laid('a', name, 'g1f3 b8c6 f1b5'), laid('b', name, 'g1f3 b8c6 d2d4')])).toEqual([name, `${name}, 3.d4`]);
      expect(boardNames([laid('a', name, 'g1f3 b8c6'), laid('b', name, 'g1f3 b8c6')])).toEqual([name, `${name} (2)`]);
    });
  });

  test('of the board a thread is named after are not the title once more', () => {
    const played = move(freeBoard('a'), 'e2e4', 0);
    const both = makeThread('t', 'blue', [game(), freeBoard('b')]);
    expect(tabNames(both)).toEqual(['The game', 'Board']);
    expect(['b', 'elsewhere'].map((id) => tabName(both, id))).toEqual(['Board', null]);
    expect(tabNames(thread(played))).toEqual(['The game']);
    expect(tabNames(thread(setBoard('s', 'set', 'Forks')))).toEqual(['The puzzle']);
    expect(tabNames(thread(freeBoard('a')))).toEqual(['Board']);
    // A thread that was given a name says nothing of what is on the board.
    expect(tabNames(thread(game(), { name: 'Sunday' }))).toEqual(['Lost to example_friend']);
    expect(tabNames(thread({ ...game(), name: 'Round 4' }))).toEqual(['Round 4']);
  });

  test('of a scoresheet are those of the set or the lesson on it, whatever the player calls the board', () => {
    expect(sheetName({ ...setBoard('s', 'set', 'Missed winning captures'), name: 'Sunday' })).toBe('Missed winning captures');
    expect(sheetName(setBoard('s', 'set'))).toBe('Puzzles');
    expect(sheetName(walkBoard('a', { id: 'w1', title: 'The pawn' }))).toBe('The pawn');
    expect(sheetName(lessonBoard('c', { id: 'l', opening: { name: 'Ponziani Opening' } }))).toBe('Ponziani');
    expect([game(), freeBoard('a')].map(sheetName)).toEqual(['Scoresheet', 'Scoresheet']);
  });

  test('of a thread with one set of puzzles after the other are those of the set that goes on', () => {
    const mates = about<'puzzles'>(setBoard('a', 's1', 'Mate in one'), { count: 10, done: 10 });
    const loose = about<'puzzles'>(setBoard('b', 's2', 'Nothing left loose'), { count: 8 });
    const both = makeThread('t', 'blue', [mates, loose]);
    expect(titleOf(both)).toBe('Nothing left loose');
    expect(aboutOf(both, NOW)).toBe('Puzzles, 0 of 8 done');
    // Beside a second set "The puzzle" would say nothing, and each has its own name.
    expect(tabNames(both)).toEqual(['Mate in one', 'Nothing left loose']);
  });

  test('of a thread with one lesson after the other are those of the lesson that goes on', () => {
    const pawn = walkBoard('a', { id: 'w1', title: 'The pawn' });
    const both = makeThread('t', 'blue', [pawn, walkBoard('b', { id: 'w2', title: 'The rook' })]);
    expect(titleOf(thread(pawn))).toBe('The pawn');
    expect(tabNames(thread(pawn))).toEqual(['The lesson']);
    expect(titleOf(both)).toBe('The rook');
    expect(tabNames(both)).toEqual(['The pawn', 'The rook']);
    // A game that the coach opened there is no lesson.
    expect(titleOf(makeThread('t', 'blue', [pawn, game()]))).toBe('The pawn');
  });

  test('of a thread are what it is about, then the first question, and the player has the last word', () => {
    expect(titleOf(thread(freeBoard('a')))).toBe(NEW_THREAD);
    expect(titleOf(thread(freeBoard('a'), { asked: 'What is a fork?' }))).toBe('What is a fork?');
    expect(titleOf(thread(game(), { asked: 'What is a fork?' }))).toBe('Lost to example_friend');
    expect(titleOf(thread(game(), { name: 'Sunday' }))).toBe('Sunday');
    // One that was kept before such characters were taken out.
    expect(titleOf(thread(game(), { name: '\u202eSunday' }))).toBe('Sunday');
    expect(boardNames([{ ...game(), name: '\u202eRound 4' }])).toEqual(['Round 4']);
    expect(titleOf(thread(positionBoard('p', '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1')))).toBe('A position');
  });

  test('of a game against Stockfish stay the same once it plays at a step', () => {
    const one = move(freeBoard('a'), 'e2e4', 0);
    expect(titleOf(thread(one))).toBe('Against Stockfish');
    expect(titleOf(thread(engineMove(one, playFen(one), 'e7e5', 4)))).toBe('Against Stockfish');
  });

  test('of an AI game that the player has a side in are the other side alone, here and with the server', () => {
    const called = (title: string) => titleOf(thread(aiBoard('a', { id: 'x', title })));
    expect(called('You against Stockfish, step 8')).toBe('Against Stockfish');
    expect(called('Opus 5.6 against you')).toBe('Against Opus 5.6');
    expect(called('Opus 5.6 against Stockfish, step 8')).toBe('Opus 5.6 against Stockfish, step 8');
    const chat = { id: 'c', name: null, message: 'Who is better?', about: { kind: 'ai_game', id: 'x', title: 'Stockfish, step 8 against You' } } as unknown as ChatSummary;
    expect(titleAway(chat)).toBe('Against Stockfish');
    expect(titleAway({ ...chat, name: 'Sunday' })).toBe('Sunday');
  });

  test('that are a long question are cut at a word', () => {
    expect(cut('Why did I lose this game when I was a whole rook up?')).toBe('Why did I lose this game when I was a...');
    expect(cut('Short')).toBe('Short');
    expect(cut('a'.repeat(60))).toHaveLength(40);
  });

  test('that the coach laid are called by the move that led there, where its words over them begin with that', () => {
    expect(laidName('After 24...Kb8: 25.Rb1 goes after your pawn on b7.')).toBe('After 24...Kb8');
    expect(laidName('12.Qe2: the queen covers b2')).toBe('12.Qe2');
    expect(laidName('White wins like this: 1.Kd5')).toBe('White wins like this: 1.Kd5');
    expect(laidName('The rook ends on d1')).toBe('The rook ends on d1');
  });
});

test('the second line says what kind of thing it is and how far it is', () => {
  const says = (board: Board, set: Partial<Thread> = {}) => aboutOf(thread(board, set), NOW);
  expect(says(freeBoard('a'))).toBe('Ask, or move a piece');
  expect(says(freeBoard('a'), { asked: 'Why?' })).toBe('Question');
  expect(says(game())).toBe('Game, 20 December');
  expect(says(about<'game'>(game(), { toSee: [3, 9] }))).toBe('2 moments to look at');
  // The same number as beside the board, where it says "Moment 1 of 3".
  expect(says(about<'game'>(game(), { moments: [2, 3, 9], toSee: [3, 9] }))).toBe('1 of 3 moments seen');
  expect(says(about<'puzzles'>(setBoard('s', 'set', 'Forks'), { count: 8, done: 2 }))).toBe('Puzzles, 2 of 8 done');
  const against = gameFrom('p', { title: 'The ending', level: 3 });
  expect(says(against)).toBe('Move 1');
  expect(says(resign(against))).toBe('You lost');
});

describe('the word at the right of a thread is the first that is true', () => {
  const mine = gameFrom('p', { level: 3 });
  const running = { ...INITIAL_CHAT_STATE, turn: { status: 'running' as const, startedAt: '', assistantId: 'x' } };

  test('from what failed, through the coach, to whose move it is', () => {
    expect(stateOf(thread(mine))).toBe('Your move');
    expect(stateOf(thread(mine, { unread: true }))).toBe('New answer');
    expect(stateOf(thread(mine, { unread: true, chat: running }))).toBe('Thinking');
    expect(stateOf(thread(mine, { chat: { ...INITIAL_CHAT_STATE, error: { kind: 'unreachable', message: '', retryOf: 'u' } } }))).toBe('Not sent');
    expect(stateOf(thread(freeBoard('a')))).toBeNull();
    expect(stateOf(thread(about<'puzzles'>(setBoard('s', 'set', 'Forks'), { count: 8, done: 2 })))).toBeNull();
  });

  test('an answer that was going on when the page closed still counts, until it has been read', () => {
    expect(stateOf(thread(freeBoard('a'), { cut: 'u', words: 'kept' }))).toBe('Thinking');
    expect(stateOf(thread(freeBoard('a'), { cut: 'u', words: 'here' }))).toBeNull();
  });

  test('a game between AIs says that it goes on or that it waits', () => {
    const ai = (status: 'playing' | 'paused' | 'your_move'): Board => ({ ...freeBoard('x'), subject: { kind: 'ai', id: 'a', title: 'One against another', status, mine: null } });
    expect([ai('playing'), ai('paused'), ai('your_move')].map((board) => stateOf(thread(board)))).toEqual(['Live', 'Paused', 'Your move']);
  });
});

describe('the list', () => {
  const chat = (id: string, set: Partial<ChatSummary> = {}) =>
    ({ session_id: id, message: 'What is a pin?', name: null, color: null, about: null, board: null, status: 'done', started_at: '2026-12-22T10:00:00Z', used_at: '2026-12-22T10:00:00Z', ...set }) as ChatSummary;

  test('has the thread used last first, with the conversations of other devices at their time', () => {
    const space = newWorkspace('a', 'b', Date.parse('2026-12-23T10:00:00Z'));
    const later = chat('s2', { used_at: '2026-12-24T10:00:00Z', about: { kind: 'game', id: '1', title: 'Beat example_friend' } });
    expect(rowsOf({ ...space, known: [chat('s1'), later] }).map(({ id, title, about: is, away }) => [id, title, is, away])).toEqual([
      ['s2', 'Beat example_friend', 'Game', true],
      ['a', NEW_THREAD, 'Ask, or move a piece', false],
      ['s1', 'What is a pin?', 'Question', true],
    ]);
  });

  test('has a conversation once, also when its thread here was deleted', () => {
    const space = newWorkspace('a', 'b', 0);
    const own = space.threads.map((one): Thread => ({ ...one, chat: { ...one.chat, sessionId: 's1' } }));
    expect(rowsOf({ ...space, threads: own, known: [chat('s1')] })).toHaveLength(1);
    expect(rowsOf({ ...space, closed: own, known: [chat('s1')] })).toHaveLength(1);
  });
});
