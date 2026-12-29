/** A game that is pasted into a thread, from the paste to its review: what is asked of the server and what is on the board. */
import { api, ApiError } from '@/api/client';
import type { GameReview, Job, ReadGame } from '@/api/types';

import { closeWindow, useOpen } from '../board/play/open';
import { followJob } from '../jobs';
import { START_FEN } from '../store/model';
import { titleOf } from '../store/names';
import { stripOf } from '../store/status';
import { workspace } from '../store/workspace';
import { hideToast, toastNow } from '../toast';
import { gameFrom, playMove, resign } from '../store/play';
import { goTo, newThread, pasteBoard, playAgain } from './actions';
import { tellWords } from './walks';
import { keepPasted, keepRead } from './keep';

jest.mock('../motion', () => ({ reducedMotion: () => true }));
jest.mock('../jobs', () => ({ followJob: jest.fn(), startJob: jest.fn(() => Promise.resolve()) }));
jest.mock('react', () => ({ ...jest.requireActual<object>('react'), useSyncExternalStore: (_: unknown, now: () => unknown) => now() }));

const PGN = '[White "Alex"]\n[Black "Sam"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
const MOVES = [['f2f3', 'f3'], ['e7e5', 'e5'], ['g2g4', 'g4'], ['d8h4', 'Qh4#']].map(([uci, san]) => ({ uci: uci!, san: san! }));
const read = (set: Partial<ReadGame> = {}) => ({ id: null, white: 'Alex', black: 'Sam', result: '0-1', yours: null, start_fen: START_FEN, moves: MOVES, pgn: PGN, more: 0, ...set }) as ReadGame;
const job = { id: 'j', kind: 'game', status: 'queued' } as Job;
const readGame = jest.spyOn(api, 'readGame');
const keepGame = jest.spyOn(api, 'keepGame');
const boards = () => workspace.active().boards.length;

beforeEach(() => {
  jest.clearAllMocks();
  hideToast();
  closeWindow();
  global.requestAnimationFrame = () => 0;
  keepGame.mockResolvedValue({ id: 'pgn1', job });
  newThread();
  expect(pasteBoard(PGN)).toBe(true);
});
afterEach(hideToast);
afterAll(() => {
  workspace.keepNow();
  hideToast();
});

test('it is called by who played it, and is nobody\'s yet', () => {
  expect(workspace.onShow().subject).toMatchObject({ kind: 'play', label: 'Alex against Sam' });
  expect(titleOf(workspace.active())).toBe('Alex against Sam');
  expect(keepGame).not.toHaveBeenCalled();
  // It begins at its start, and its end is said there and not of the player.
  expect(stripOf(workspace.onShow()).left).toBe('White to move');
  goTo(4);
  expect(stripOf(workspace.onShow()).left).toBe('Checkmate. Black won');
});

test('several at once get a board each, the first is on show, and it is said', () => {
  newThread();
  expect(pasteBoard(`${PGN}\n\n${PGN.replace('Alex', 'Robin')}`)).toBe(true);
  expect(workspace.active().boards.map(({ subject }) => subject.kind === 'play' && subject.label)).toEqual(expect.arrayContaining(['Alex against Sam', 'Robin against Sam']));
  expect(workspace.onShow().subject).toMatchObject({ label: 'Alex against Sam' });
  expect(toastNow()).toMatchObject({ text: '2 games, each on a board of its own.' });
});

test('a position that cannot be so gets no board, and neither does a game that begins from one', () => {
  const [fen, count] = ['4k3/8/8/8/8/8/4R3/4K3 w - - 0 1', boards()];
  for (const text of [fen, `[White "Alex"]\n[SetUp "1"]\n[FEN "${fen}"]\n\n1. Kd1 Kd8`]) expect(pasteBoard(text)).toBe(false);
  expect(boards()).toBe(count);
  expect(pasteBoard(fen.replace(' w ', ' b '))).toBe(true);
  expect(workspace.onShow().line.start).toBe(fen.replace(' w ', ' b '));
});

test('nobody castles without a rook on a position that is pasted, whatever its FEN says', () => {
  expect(pasteBoard('4k3/8/8/8/8/8/4P3/4K3 w KQkq - 0 1')).toBe(true);
  const at = workspace.onShow();
  expect(playMove(at, 'e1g1', 0)).toBe(at);
});

test('one that the player is not known in is kept as a game of others, on the board it is on', async () => {
  readGame.mockResolvedValue(read());
  const [before, count] = [workspace.onShow(), boards()];
  goTo(3);
  await keepPasted(workspace.onShow());
  expect(readGame).toHaveBeenCalledWith(expect.stringContaining('1. f3 e5 2. g4 Qh4#'));
  expect(keepGame).toHaveBeenCalledWith({ pgn: PGN, side: 'white', yours: false, result: '0-1' });
  expect(followJob).toHaveBeenCalledWith(job, 'Alex against Sam');
  const board = workspace.onShow();
  expect([board.id, boards(), board.line.cursor]).toEqual([before.id, count, 3]);
  expect(board.subject).toMatchObject({ kind: 'game', id: 'pgn1', players: 'Alex against Sam', outcome: 'lost', ready: true });
  expect(toastNow()).toMatchObject({ text: 'Kept as a game of others.', action: { label: 'I played in it' } });
});

test('it can be put right: then it counts as their own, on the same board', async () => {
  readGame.mockResolvedValue(read());
  await keepPasted(workspace.onShow());
  const { id } = workspace.onShow();
  toastNow()!.action!.run();
  expect(useOpen()).toMatchObject({ board: id });
  await keepRead(read(), { who: 'black', side: 'white', result: '0-1' }, id);
  expect(keepGame).toHaveBeenLastCalledWith({ pgn: PGN, side: 'black', yours: true, result: '0-1' });
  expect(workspace.onShow()).toMatchObject({ id, side: 'black', orientation: 'black', subject: { id: 'pgn1', players: null, opponent: 'Alex', outcome: 'won' } });
});

test('one with their username on it is theirs, without a question', async () => {
  readGame.mockResolvedValue(read({ yours: 'black' }));
  await keepPasted(workspace.onShow());
  expect(keepGame).toHaveBeenCalledWith({ pgn: PGN, side: 'black', yours: true, result: '0-1' });
  expect(workspace.onShow().subject).toMatchObject({ players: null, opponent: 'Alex', outcome: 'won' });
  expect(toastNow()).toBeNull();
});

test('only a game that does not say how it ended is asked about first', async () => {
  readGame.mockResolvedValue(read({ result: null }));
  await keepPasted(workspace.onShow());
  expect(keepGame).not.toHaveBeenCalled();
  expect(useOpen()).toMatchObject({ board: workspace.onShow().id, read: { result: null } });
});

test('one that is among their games already is that game', async () => {
  readGame.mockResolvedValue(read({ id: '77', yours: 'white' }));
  const review = { id: '77', analysed: false, time_class: 'blitz', outcome: 'lost', color: 'white', opponent: 'Sam', players: null, ended_at: '2026-12-20T10:00:00Z', moves: [], moments: [], line: MOVES, start_fen: START_FEN } as unknown as GameReview;
  const game = jest.spyOn(api, 'game').mockResolvedValue(review);
  await keepPasted(workspace.onShow());
  expect(workspace.onShow().subject).toMatchObject({ kind: 'game', id: '77', outcome: 'lost' });
  newThread();
  pasteBoard(PGN);
  game.mockRejectedValue(new ApiError('not_found', 'No game.', 404));
  readGame.mockResolvedValue(read({ id: '78', yours: 'white' }));
  keepGame.mockResolvedValue({ id: '78', job });
  await keepPasted(workspace.onShow());
  expect(keepGame).toHaveBeenCalledWith({ pgn: PGN, side: 'white', yours: true, result: '0-1' });
  expect(workspace.onShow().subject).toMatchObject({ kind: 'game', id: '78', players: null });
});

test('a game that is played again is told apart from the one before, until that is taken back', () => {
  const talk = () => workspace.active().chat.items.map((item) => (item.kind === 'notice' ? item.text : item.kind));
  const played = resign({ ...gameFrom('x', { level: 3 }), line: workspace.onShow().line });
  workspace.change(({ id }) => ({ ...played, id }));
  playAgain();
  expect(talk()).toEqual([]);
  workspace.change(({ id }) => ({ ...played, id }));
  tellWords(workspace.active().id, 'You gave up a rook there.');
  playAgain();
  expect(talk()).toEqual(['assistant', 'A new game.']);
  toastNow()!.action!.run();
  expect(talk()).toEqual(['assistant']);
  expect(workspace.onShow().line.moves).toHaveLength(4);
});

test('nothing changes when it could not be kept', async () => {
  readGame.mockRejectedValue(new ApiError('unavailable', 'Down.', null));
  const before = workspace.onShow();
  await expect(keepPasted(before)).rejects.toThrow('Down.');
  expect(workspace.onShow()).toBe(before);
});
