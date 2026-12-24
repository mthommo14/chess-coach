import AsyncStorage from '@react-native-async-storage/async-storage';

import type { BoardEvent, Puzzle, PuzzleSet } from '@/api/types';
import fixtures from '../../../dev/fixtures/puzzles.json';

import { INITIAL_PRACTICE, practiceReducer, START_FEN, type PracticeAction, type PracticeState } from './practiceModel';
import { readBoard, STORAGE_KEY } from './stored';

const [FIRST, SECOND] = fixtures as unknown as [Puzzle, Puzzle];
const SET: PuzzleSet = {
  id: 'set_1',
  title: 'Forks',
  rationale: 'Because.',
  created_at: '2026-12-20T03:15:00Z',
  count: 2,
  attempted: 0,
  solved_first_try: 0,
  puzzles: [FIRST, SECOND],
};
const EVENT: BoardEvent = {
  id: 'board_1',
  kind: 'find_move',
  fen: START_FEN,
  orientation: 'black',
  caption: 'The start.',
  arrows: [],
  highlights: [],
  moves: [],
  prompt: 'Begin.',
  answers: [{ uci: 'e2e4', san: 'e4', win: 52 }],
  answer_kind: 'best',
};

const run = (actions: readonly PracticeAction[]) => actions.reduce(practiceReducer, INITIAL_PRACTICE);
const PLAYED = run([{ type: 'move', uci: 'e2e4', now: 1 }, { type: 'mark_seen' }, { type: 'move', uci: 'e7e5', now: 2 }, { type: 'step', delta: -1 }]);
const SKIPPED = run([
  { type: 'open_set', set: SET, progress: { version: 1, results: {}, started: null, restarted: false, round: 0 }, restart: false, id: 'p1', now: 0 },
  { type: 'puzzle', action: { type: 'skip', now: 5 } },
]);
const ASKED = [{ type: 'board_event', event: EVENT, id: 'a1' }, { type: 'move', uci: 'd2d4', now: 6 }].reduce(
  (state, action) => practiceReducer(state, action as PracticeAction),
  SKIPPED,
);

/** What comes back of a board whose stored text was changed by `spoil`. */
async function back(state: PracticeState, spoil: (stored: any) => unknown = (stored) => stored): Promise<PracticeState | null> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(spoil(JSON.parse(JSON.stringify(state)))));
  return readBoard();
}

beforeEach(() => AsyncStorage.clear());

test('the board comes back as it was left', async () => {
  expect(await back(PLAYED)).toEqual(PLAYED);
  expect(await back(SKIPPED)).toEqual(SKIPPED);
  expect(ASKED).toMatchObject({ activity: { tries: [{ uci: 'd2d4' }] }, pendingAnswer: { uci: 'd2d4' }, suspended: { index: 0 } });
  expect(await back(ASKED)).toEqual(ASKED);
});

test('nothing plays by itself when the app opens', async () => {
  const line = run([{ type: 'board_event', event: { ...EVENT, kind: 'line', moves: [{ uci: 'e2e4', san: 'e4', note: null }] }, id: 'a1' }]);
  expect(line.autoplay).toBe(true);
  expect(await back(line)).toEqual({ ...line, autoplay: false });
});

test.each<[string, PracticeState, (stored: any) => unknown]>([
  ['no board at all', PLAYED, () => 'text'],
  ['another version', PLAYED, (stored) => ({ ...stored, version: 2 })],
  ['no activity', PLAYED, (stored) => ({ ...stored, activity: 'free' })],
  ['an activity nobody knows', PLAYED, (stored) => ({ ...stored, activity: { kind: 'dance', id: 'x' } })],
  ['no position to begin from', PLAYED, (stored) => ({ ...stored, start: 'text' })],
  ['no list of moves', PLAYED, (stored) => ({ ...stored, moves: null })],
  ['a move without its position', PLAYED, (stored) => ({ ...stored, moves: [{ uci: 'e2e4', san: 'e4' }] })],
  ['a coach’s position without its arrows', ASKED, (stored) => ({ ...stored, activity: { ...stored.activity, event: { ...EVENT, arrows: null } } })],
  ['a set without its puzzles', SKIPPED, (stored) => ({ ...stored, activity: { ...stored.activity, session: { ...stored.activity.session, set: { id: 'set_1' } } } })],
  ['a puzzle that is none', SKIPPED, (stored) => ({ ...stored, activity: { ...stored.activity, session: { ...stored.activity.session, puzzle: {} } } })],
])('a board that cannot be read is none: %s', async (_, state, spoil) => {
  expect(await back(state, spoil)).toBeNull();
});

test('a set in the background that cannot be read leaves the board as it is', async () => {
  expect(await back(ASKED, (stored) => ({ ...stored, suspended: { set: 'text' } }))).toEqual({ ...ASKED, suspended: null });
});

test('a small part that cannot be read is left out', async () => {
  const spoilt = await back(ASKED, (stored) => ({ ...stored, cursor: 9, seen: 'text', pendingAnswer: {}, orientation: 'up' }));
  expect(spoilt).toEqual({ ...ASKED, cursor: 1, seen: null, pendingAnswer: null, orientation: 'white' });
});
