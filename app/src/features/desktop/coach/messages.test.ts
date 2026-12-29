import type { BoardEvent, Puzzle } from '@/api/types';
import type { AssistantItem, AssistantPart, TranscriptItem, UserItem } from '@/features/chat/chatReducer';

import shared from '../../../../../docs/shared.json';

import { READING } from '../shell/first/told';
import { answerOf, DOES, endOf, entriesOf, saysOfSet, soFar, untilSolved, whereOf, wholeWords, type Told } from './messages';
import { readMoves } from './moves';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const event = (id: string, set: Partial<BoardEvent> = {}): BoardEvent => ({
  id, kind: 'position', fen: START, orientation: 'white', caption: `About ${id}.`, arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null, ...set,
});
const text = (words: string): AssistantPart => ({ kind: 'text', id: `t:${words}`, text: words });
const tool = (name: string, set: Partial<Extract<AssistantPart, { kind: 'tool' }>> = {}): AssistantPart => ({
  kind: 'tool', id: `p:${name}`, toolId: name, name, label: `Doing ${name}`, status: 'ok', summary: `Did ${name}`, ...set,
});
const board = (one: BoardEvent): AssistantPart => ({ kind: 'board', id: `p:${one.id}`, event: one });
const item = (parts: readonly AssistantPart[], status: AssistantItem['status'] = 'done'): AssistantItem => ({ kind: 'assistant', id: 'a', parts, createdAt: '', status });
const drawn = (one: AssistantItem) => answerOf(one).rows.map(({ spot, parts }) => [spot?.kind === 'event' ? spot.event.id : null, ...parts]);

test('each board begins a row with the words that follow it', () => {
  expect(drawn(item([text('Two ideas.'), board(event('b1')), text('First this.'), board(event('b2')), text('Then that.')]))).toEqual([
    [null, 'Two ideas.'], ['b1', 'First this.'], ['b2', 'Then that.'],
  ]);
});

test('a board at the end belongs to the words before it, and one without words says what it is', () => {
  expect(drawn(item([text('Look at f7.'), board(event('b1'))]))).toEqual([['b1', 'Look at f7.']]);
  expect(drawn(item([board(event('b1')), board(event('b2', { prompt: 'What can the knight take?' }))]))).toEqual([['b1', 'About b1.'], ['b2', 'What can the knight take?']]);
});

test('while it is written nothing changes its place', () => {
  expect(drawn(item([text('Look at f7.'), board(event('b1'))], 'streaming'))).toEqual([[null, 'Look at f7.'], ['b1']]);
});

test('what it made stands among the words', () => {
  const set = { id: 's', title: 'Forks', rationale: '', created_at: '', count: 10, attempted: 0, solved_first_try: 0 };
  const parts = [text('Ten forks.'), { kind: 'puzzle_set', id: 'p', set } as const, text('Start when you like.')];
  expect(drawn(item(parts))).toEqual([[null, 'Ten forks.', { kind: 'set', set }, 'Start when you like.']]);
});

test('it says what it looked at once each, and not what it did', () => {
  const parts = [tool('list_games', { summary: 'Read 5 games' }), tool('review_game', { summary: 'Read 5 games' }), tool('get_mistakes'), tool('show_line'), tool('query_data', { status: 'failed' }), text('So.')];
  expect(answerOf(item(parts)).looked).toEqual(['Read 5 games', 'Did get_mistakes']);
});

test('it says what it is doing from the first moment until its words come', () => {
  const doing = (...parts: AssistantPart[]) => answerOf(item(parts, 'streaming'), { about: '7.Nf3' }).doing;
  expect(doing()).toBe('Looking at 7.Nf3');
  expect(answerOf(item([], 'streaming')).doing).toBe('Reading your question');
  expect(doing(tool('list_games', { status: 'running' }))).toBe('Doing list_games');
  // What came of it, until there is something else to say.
  expect(doing(tool('list_games'))).toBe('Did list_games');
  expect(doing(tool('list_games'), tool('query_data', { status: 'failed', summary: 'No.' }))).toBe('Finding the words');
  // What it did, and did not look up, is on the board already.
  expect(doing(tool('show_line'))).toBe('Finding the words');
  expect(doing(tool('list_games'), text('You castled'))).toBeNull();
  // A first word that has only begun is no word yet, and the line about it stays until there is one.
  expect(doing(tool('list_games'), text('Yo'))).toBe('Did list_games');
  expect(answerOf(item([text('Yo')], 'streaming')).rows).toEqual([]);
  expect(answerOf(item([text('You cas')], 'streaming')).rows).toMatchObject([{ parts: ['You'] }]);
  expect(answerOf(item([text('You cas')])).rows).toMatchObject([{ parts: ['You cas'] }]);
  expect(answerOf(item([text('You castled')], 'streaming'), { stopping: true }).doing).toBe('Stopping');
  expect(answerOf(item([])).doing).toBeNull();
});

test('a question stands after the move it was about, also when it was asked later', () => {
  const at = (ply: number): Told => ({ id: `m${ply}`, spot: { kind: 'ply', ply, fen: `fen${ply}`, flip: false }, parts: [] });
  const asks = (id: string, board: object | null) => ({ kind: 'user', id, text: id, createdAt: '', board }) as unknown as UserItem;
  const reply = (id: string): AssistantItem => ({ ...item([text('So.')]), id });
  const order = (items: Parameters<typeof entriesOf>[0], told: readonly Told[]) => entriesOf(items, told).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id));
  const first: Told = { id: 'first', spot: null, parts: [] };
  expect(order([asks('q1', { fen: 'x', game: { game_id: 'g', ply: 29 } }), reply('a1'), asks('q2', null), asks('q3', { fen: 'fen14' }), reply('a3')], [first, at(14), at(28), at(30)])).toEqual([
    'first', 'm14', 'q3', 'a3', 'm28', 'q1', 'a1', 'q2', 'm30',
  ]);
  expect(order([asks('q1', { fen: 'x', game: { game_id: 'g', ply: 3 } })], [first, at(14)])).toEqual(['first', 'q1', 'm14']);
  expect(order([reply('a1'), asks('q1', { fen: 'x' })], [])).toEqual(['a1', 'q1']);
  // The row of a puzzle comes when it is over: what was asked before that stands before it.
  const puzzle = (index: number, status: string) => ({ fen: `fen${index}`, puzzle: { index, status } });
  expect(order([asks('clue', puzzle(1, 'solving')), asks('why', puzzle(1, 'solved')), asks('next', puzzle(2, 'solving'))], [first, at(0), at(1)])).toEqual(['first', 'm0', 'clue', 'm1', 'why', 'next']);
});

test('what was asked during the first puzzle stands before what is said of it, also when nothing is said of the whole set', () => {
  const at = (ply: number): Told => ({ id: `m${ply}`, spot: { kind: 'ply', ply, fen: `fen${ply}`, flip: false }, parts: [] });
  const asks = (id: string, index: number, status: string) => ({ kind: 'user', id, text: id, createdAt: '', board: { fen: 'x', puzzle: { index, status } } }) as unknown as UserItem;
  const reply = (id: string): AssistantItem => ({ ...item([text('So.')]), id });
  const order = entriesOf([asks('clue', 0, 'solving'), reply('a1'), asks('why', 0, 'solved'), reply('a2'), asks('next', 1, 'solving')], [at(0), at(1)]).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id));
  expect(order).toEqual(['clue', 'a1', 'm0', 'why', 'a2', 'next', 'm1']);
});

test('the coach has said what is in a set, or is still about to', () => {
  const set = { id: 's', title: 'Forks', rationale: '', created_at: '', count: 10, attempted: 0, solved_first_try: 0 };
  const made = { kind: 'puzzle_set', id: 'p', set } as const;
  expect(saysOfSet([item([text('I will look.'), made, text('Ten forks are on the board.')])], 's')).toBe(true);
  expect(saysOfSet([item([text('I will look.'), made], 'streaming')], 's')).toBe(true);
  expect(saysOfSet([item([text('I will look.'), made])], 's')).toBe(false);
  expect(saysOfSet([item([made, text('Ten forks are on the board.')])], 'another')).toBe(false);
  expect(saysOfSet([], 's')).toBe(false);
});

test('how it stands comes after everything that was said', () => {
  const stands: Told = { id: 'stands', spot: null, parts: ['We are at move 6. Go on when you like.'] };
  expect(entriesOf([item([text('So.')])], [], stands).at(-1)).toEqual({ kind: 'told', row: stands });
});

test('what a wrong try runs into stands before what was said after it, and after what was said before', () => {
  const stands: Told = { id: 'stands', spot: null, parts: ['1...Qe7 loses the queen.'], tried: { puzzle: 'p', count: 2 } };
  const said = (id: string, wrong: number, puzzle = 'p') =>
    ({ ...item([text('So.')]), id, board: { fen: 'x', puzzle: { puzzle_id: puzzle, index: 0, status: 'solving', wrong_moves: Array(wrong).fill({}) } } }) as unknown as AssistantItem;
  const order = (...items: readonly AssistantItem[]) => entriesOf(items, [], stands).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id));
  expect(order(said('another', 3, 'o'), said('stuck', 1), said('clue', 2), said('more', 2))).toEqual(['another', 'stuck', 'stands', 'clue', 'more']);
  expect(order(said('stuck', 1))).toEqual(['stuck', 'stands']);
});

test('what is asked about a game that is over stands after how it ended', () => {
  const stands: Told = { id: 'stands', spot: null, parts: ['You gave up at move 5.'], ended: 'end' };
  const asks = (id: string, fen: string) => ({ kind: 'user', id, text: id, createdAt: '', board: { fen } }) as unknown as UserItem;
  const reply = (id: string): AssistantItem => ({ ...item([text('So.')]), id });
  const order = entriesOf([asks('q1', 'before'), reply('a1'), asks('q2', 'end'), reply('a2')], [], stands).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id));
  expect(order).toEqual(['q1', 'a1', 'stands', 'q2', 'a2']);
});

test('what led to a set stands before it, and not after the puzzles that are over', () => {
  const set = { id: 's', title: 'Forks', rationale: '', created_at: '', count: 10, attempted: 0, solved_first_try: 0 };
  const asks = (id: string, puzzle: object | null) => ({ kind: 'user', id, text: id, createdAt: '', board: puzzle && { fen: 'x', puzzle } }) as unknown as UserItem;
  const opens: AssistantItem = { ...item([text('The set is open.'), { kind: 'puzzle_set', id: 'p', set }]), id: 'opens' };
  const why: Told = { id: 'why', spot: null, parts: [], begins: 's' };
  const over: Told = { id: 'p0', spot: { kind: 'ply', ply: 0, fen: 'fen0', flip: false }, parts: [] };
  const order = (told: readonly Told[]) =>
    entriesOf([asks('ten minutes', null), opens, asks('clue', { index: 0, status: 'solving' }), asks('thanks', null)], told).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id));
  expect(order([why, over])).toEqual(['ten minutes', 'opens', 'why', 'clue', 'thanks', 'p0']);
  expect(order([{ ...why, begins: 'another' }])).toEqual(['why', 'ten minutes', 'opens', 'clue', 'thanks']);
});

test('what was said of the puzzles of another set stands before a set, and never under its puzzles', () => {
  const said = (kind: 'user' | 'assistant', id: string, set: string | null, index = 0, status = 'failed') =>
    ({ ...item([text(id)]), kind, id, text: id, board: { fen: 'x', puzzle: set && { set_id: set, puzzle_id: `${set}${index}`, index, status, wrong_moves: [] } } }) as unknown as TranscriptItem;
  const order = (set: string, told: readonly number[], ...items: readonly TranscriptItem[]) =>
    entriesOf(items, [{ id: 'why', spot: null, parts: [], begins: set }, ...told.map((ply): Told => ({ id: `p${ply}`, spot: { kind: 'ply', ply, fen: `fen${ply}`, flip: false }, parts: [] }))]).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id));
  const last = said('assistant', 'the last of the old set', 'old', 7);
  expect(order('new', [], said('user', 'a question', null), last)).toEqual(['a question', 'the last of the old set', 'why']);
  expect(order('new', [0, 1], last, said('assistant', 'the first of the new set', 'new'))).toEqual(['the last of the old set', 'why', 'p0', 'the first of the new set', 'p1']);
  // Back in the old set each word of its own is at its puzzle again.
  const talk = [said('user', 'why', 'old', 1), said('assistant', 'because', null), said('assistant', 'the first of the new set', 'new')];
  expect(order('old', [0, 1, 2], ...talk)).toEqual(['the first of the new set', 'why', 'p0', 'p1', 'why', 'because', 'p2']);
});

test('an answer about the position of a puzzle waits until that is solved, and one about the puzzle itself does not', () => {
  // The player has castled, and Black took on e4 where it was better to take back on c6.
  const fen = 'r1bqkb1r/1ppp1ppp/p1B2n2/4p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 0 5';
  const after = 'r1bqkb1r/1ppp1ppp/p1B5/4p3/4n3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 0 6';
  const puzzle = { id: 'p', fen, played: { uci: 'f6e4', san: 'Nxe4', loss: 0.3 } } as unknown as Puzzle;
  const asks = (id: string, board: object | null) => ({ kind: 'user', id, text: id, createdAt: '', board }) as unknown as UserItem;
  const reply = (id: string): AssistantItem => ({ ...item([text('Taking on c6 was better.')]), id });
  const seen = (...items: readonly TranscriptItem[]) => untilSolved(items, puzzle).map(({ kind, id }) => (kind === 'notice' ? 'hidden' : id));
  const why = [asks('why', { fen: after, puzzle: null }), reply('because')];
  expect(seen(...why, asks('and then', null), reply('more'), reply('a remark'))).toEqual(['why', 'hidden', 'and then', 'hidden', 'a remark']);
  expect(seen(asks('what now', { fen, puzzle: null }), reply('because'), asks('the start', { fen: START, puzzle: null }), reply('a pawn'))).toEqual(['what now', 'hidden', 'the start', 'a pawn']);
  expect(seen(asks('a clue', { fen, puzzle: { puzzle_id: 'p' } }), reply('look at c6'))).toEqual(['a clue', 'look at c6']);
  expect(untilSolved(why, puzzle)[1]).toMatchObject({ kind: 'notice', text: 'The answer is hidden until you solve this puzzle.' });
});

test('what is said of a board that was pasted stands under what was said before it came', () => {
  const said = (id: string, start_fen: string | null, ...moves: readonly string[]) => ({ kind: 'user', id, text: id, createdAt: '', board: start_fen && { fen: start_fen, start_fen, moves: moves.map((uci) => ({ uci })) } }) as unknown as TranscriptItem;
  const order = (items: readonly TranscriptItem[], board: Told['board']) => entriesOf(items, [{ id: 'here', spot: null, parts: [], board }]).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id));
  const position = { start: 'pasted', first: null };
  const answer = { ...item([text('So.')]), id: 'answer' };
  expect(order([said('teach me', null)], position)).toEqual(['teach me', 'here']);
  expect(order([said('before', 'start'), answer, said('about it', 'pasted'), said('and then', 'pasted', 'a7a8q')], position)).toEqual(['before', 'answer', 'here', 'about it', 'and then']);
  // It was there before anything was asked, and what nobody asked for changes nothing about that.
  expect(order([answer, said('about it', 'pasted')], position)).toEqual(['here', 'answer', 'about it']);
  // Two games begin with the same position.
  expect(order([said('before', 'start'), said('about it', 'start', 'd2d4')], { start: 'start', first: 'd2d4' })).toEqual(['before', 'here', 'about it']);
});

test('a word on a puzzle stands under what was said of it, and the news under both', () => {
  const over: Told = { id: 'p0', spot: { kind: 'ply', ply: 0, fen: 'fen0', flip: false }, parts: [] };
  const news = { kind: 'notice', id: 'news' } as unknown as TranscriptItem;
  const remark = { ...item([text('You found it in the end.')]), id: 'remark', board: { fen: 'x', puzzle: { puzzle_id: 'p', index: 0, status: 'solved', wrong_moves: [] } } } as unknown as AssistantItem;
  const found = { ...item([text('I found a moment of yours.')]), id: 'found' };
  const reading = { ...item([text('I am reading your newest games.')]), id: READING };
  const order = (items: readonly TranscriptItem[], told: readonly Told[]) => entriesOf(items, told).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id));
  expect(order([news, remark], [over])).toEqual(['p0', 'remark', 'news']);
  expect(order([found, remark], [over])).toEqual(['p0', 'remark', 'found']);
  // How far the reading of the games is stays where it began.
  expect(order([reading, remark], [{ id: 'why', spot: null, parts: [] }, over])).toEqual(['why', READING, 'p0', 'remark']);
});

test('a remark nobody asked for stays with its puzzle when more of them are over', () => {
  const at = (ply: number): Told => ({ id: `p${ply}`, spot: { kind: 'ply', ply, fen: `fen${ply}`, flip: false }, parts: [] });
  const remark = { ...item([text('So.')]), id: 'remark', board: { fen: 'x', puzzle: { puzzle_id: 'p', index: 1, status: 'failed', wrong_moves: [] } } } as unknown as AssistantItem;
  expect(entriesOf([remark], [at(0), at(1), at(2)]).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id))).toEqual(['p0', 'p1', 'remark', 'p2']);
});

test('news that is about no board stands at the end, and not beside the last remark about a puzzle', () => {
  const at = (ply: number): Told => ({ id: `p${ply}`, spot: { kind: 'ply', ply, fen: `fen${ply}`, flip: false }, parts: [] });
  const remark = { ...item([text('So.')]), id: 'remark', board: { fen: 'x', puzzle: { puzzle_id: 'p', index: 0, status: 'solved', wrong_moves: [] } } } as unknown as AssistantItem;
  const news = { ...item([text('I have looked at your last game.')]), id: 'news' };
  expect(entriesOf([remark, news], [at(0), at(1)]).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id))).toEqual(['p0', 'remark', 'p1', 'news']);
});

test('a question about another board stands at the end with its answer, and not at the puzzle that was spoken of before', () => {
  const at = (ply: number): Told => ({ id: `p${ply}`, spot: { kind: 'ply', ply, fen: `fen${ply}`, flip: false }, parts: [] });
  const remark = { ...item([text('You found it in the end.')]), id: 'remark', board: { fen: 'x', puzzle: { puzzle_id: 'p', index: 0, status: 'solved', wrong_moves: [] } } } as unknown as AssistantItem;
  const asks = { kind: 'user', id: 'asks', text: 'Which of my moves cost the most?', createdAt: '', board: { fen: 'the game' } } as unknown as UserItem;
  const answer = { ...item([text('The rook to f3.')]), id: 'answer' };
  expect(entriesOf([remark, asks, answer], [at(0), at(1)]).map((entry) => (entry.kind === 'told' ? entry.row.id : entry.item.id))).toEqual(['p0', 'remark', 'p1', 'asks', 'answer']);
});

test('the tools that are left out are tools of the server', () => {
  expect([...DOES].filter((name) => !(name in shared.tools))).toEqual([]);
});

const LEAD = { fen: START, moves: [{ uci: 'e2e4', san: 'e4', note: null }, { uci: 'e7e5', san: 'e5', note: null }] };
const AFTER = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

test('an event leaves the board with its line played as far as it plays by itself', () => {
  const line = event('b', { kind: 'line', moves: [...LEAD.moves, { uci: 'g1f3', san: 'Nf3', note: null }] });
  expect(endOf({ ...line, point: 2 })).toBe(AFTER);
  expect(endOf(line)).toContain('5N2/PPPP1PPP');
});

test('moves in the words about a question are found in what led to it', () => {
  const asks = event('b', { kind: 'find_move', fen: AFTER, lead: LEAD });
  const spot = { kind: 'event', event: asks } as const;
  const where = whereOf(spot, null);
  const found = readMoves(['After 1...e5 there is Nc3.'], [where.line], where).pieces[0]!.flatMap((piece) => (piece.kind === 'move' ? [[piece.san, piece.line.moves.length]] : []));
  expect(found).toEqual([['e5', 2], ['Nc3', 3]]);
  expect(whereOf(null, AFTER)).toEqual({ line: { start: AFTER, moves: [] }, length: 0 });
});

test('a word that has only begun waits for the rest of it, and so does the number of a move', () => {
  expect(wholeWords('Then the kni')).toBe('Then the ');
  expect(wholeWords('Then the knight ')).toBe('Then the knight ');
  expect(wholeWords('It is weak.')).toBe('It is weak.');
  expect(wholeWords('White plays 7.')).toBe('White plays ');
  expect(wholeWords('White plays 7.Nf')).toBe('White plays ');
  expect(wholeWords('N')).toBe('');
});

test('words that are still arriving show no half of a sign', () => {
  expect(soFar('Look at **the kni')).toBe('Look at **the kni**');
  expect(soFar('Look at **')).toBe('Look at ');
  expect(soFar('It is *very')).toBe('It is *very*');
  expect(soFar('See [the note](https://exam')).toBe('See the note');
  expect(soFar('* one\n* two')).toBe('* one\n* two');
  expect(soFar('**Done.** And 7...g6')).toBe('**Done.** And 7...g6');
});
