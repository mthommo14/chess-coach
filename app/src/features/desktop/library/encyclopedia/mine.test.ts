import type { Encyclopedia, NoteSummary } from '@/api/types';

import { seenIn, startsWith } from './mine';
import { rankOf } from './shelf';

const note = (id: string, title: string, set = {}) => ({ id, topic: id.split('/')[0]!, title, about: `About ${title}.`, level: 'improver', has_board: true, board: { fen: '', orientation: 'white', last_move: null }, ...set }) as unknown as NoteSummary;
const topics = [
  { id: 'first-steps', title: '', about: '', notes: [note('first-steps/1-pawn', 'The pawn')] },
  { id: 'tactics', title: '', about: '', notes: [note('tactics/fork', 'Forks', { board: null }), note('tactics/pin', 'Pins')] },
  { id: 'openings', title: '', about: '', notes: [note('openings/petrov', 'The Petrov, or Russian Defence'), note('openings/berlin', 'The Berlin Defence'), note('openings/italian', 'The Italian Game')] },
  { id: 'games', title: '', about: '', notes: Array.from({ length: 6 }, (_, index) => note(`games/${index}`, `Game ${index}`)) },
] as Encyclopedia['topics'];
const game = (opening: string, outcome = 'won') => ({ opening, outcome, yours: true }) as never;
const step = (id: string, state: string, notes: readonly string[], why = 'It comes after the last one.') => ({ id, state, skipped: false, why, notes: notes.map((one) => ({ id: one, title: '' })) });
const path = (steps: readonly object[], level = 'club') => ({ level, steps }) as never;

const names = (start: ReturnType<typeof startsWith>) => start.map(({ title, offers }) => [title, offers.map((one) => one.note.id)]);

test('the page begins with the openings that are met, then what the path is at, then games', () => {
  const games = [game('Italian Game'), game("Petrov's Defense"), game("Petrov's Defense: Classical Attack"), game("Bishop's Opening: Berlin Defense"), game("Bishop's Opening: Berlin Defense")];
  const start = startsWith(topics, { path: path([step('a', 'known', ['openings/italian']), step('b', 'open', ['tactics/fork', 'tactics/pin']), step('c', 'open', ['tactics/pin'])]), games, rank: rankOf('club'), day: 0 });
  // Once can be chance, and the Berlin of the Bishop's Opening is not the one the note is about.
  expect(names(start)).toEqual([
    ['Openings you meet', ['openings/petrov']],
    ['For your path', ['tactics/pin', 'tactics/fork']],
    ['Games to play through', ['games/0', 'games/1', 'games/2', 'games/3']],
  ]);
  expect(start[0]!.offers[0]!.detail).toBe('In 2 of your last 5 games');
});

test('other games stand there tomorrow', () => {
  const [today, tomorrow] = [0, 1].map((day) => startsWith(topics, { path: null, games: [game('Italian Game')], rank: rankOf('club'), day }).at(-1)!.offers.map((one) => one.note.id));
  expect(tomorrow).not.toEqual(today);
  expect(tomorrow).toHaveLength(4);
});

test('somebody who has never played begins at the very beginning', () => {
  expect(names(startsWith(topics, { path: path([], 'new'), games: [], rank: rankOf('new'), day: 0 }))[0]).toEqual(['From the very beginning', ['first-steps/1-pawn']]);
});

test('what stands further up is not offered again for the path', () => {
  const steps = [step('a', 'open', ['first-steps/1-pawn', 'tactics/pin'])];
  expect(names(startsWith(topics, { path: path(steps, 'new'), games: [], rank: rankOf('new'), day: 0 })).slice(0, 2)).toEqual([
    ['From the very beginning', ['first-steps/1-pawn']],
    ['For your path', ['tactics/pin']],
  ]);
});

test('an opening says how often it was met and how that went, and only of the own games', () => {
  const petrov = topics[2]!.notes[0]!;
  const others = { opening: "Petrov's Defense", outcome: 'won', yours: false } as never;
  const seen = seenIn(petrov, [game("Petrov's Defense"), game("Petrov's Defense", 'lost'), game("Petrov's Defense", 'drew'), game('Italian Game'), others], null)!;
  expect(seen.says).toBe('In 3 of your last 4 games: 1 won, 1 drawn and 1 lost.');
  expect(seen.games).toHaveLength(3);
  expect(seenIn(petrov, [game('Italian Game')], null)).toBeNull();
});

test('any other note says what the path knows from the games, and nothing where that is no number', () => {
  const fork = topics[1]!.notes[0]!;
  expect(seenIn(fork, [], path([step('b', 'open', ['tactics/fork'], '9 of your last 44 analysed games had a fork you missed or allowed.')]))).toEqual({ says: '9 of your last 44 analysed games had a fork you missed or allowed.', games: [], step: 'b' });
  expect(seenIn(fork, [], path([step('b', 'open', ['tactics/fork'])]))).toBeNull();
});
