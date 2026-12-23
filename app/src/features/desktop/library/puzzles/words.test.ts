import type { BrilliantPage, PuzzleSetSummary, PuzzleStart, PuzzleStarts } from '@/api/types';

import { ideasOf, kindsOf, leadOf, levelBelow, missedWords, setsToShow, setWords } from './words';

const START: PuzzleStart = { puzzle_id: 'lichess:a', fen: '8/8/8/8/8/8/8/K6k w - - 0 1', orientation: 'white', rating: 1650, last_move: 'h2h1' };
const today = (change: object = {}): Pick<BrilliantPage, 'today'> => ({ today: { ...START, date: '2026-12-24', set_id: null, result: null, ...change } });
const again = (due: number) => ({ due, first: null, next_at: null, after_days: 2 });

describe('the lead', () => {
  test('is the brilliant move of the day, which says who gives something away and not what', () => {
    expect(leadOf(today(), again(3))).toEqual({ does: 'solve', lead: 'White gives something away here, and it works.', about: 'Today’s brilliant move, from a real game. Rated 1650.' });
    expect(leadOf(today({ orientation: 'black', rating: null }), again(0))).toMatchObject({ lead: 'Black gives something away here, and it works.', about: 'Today’s brilliant move, from a real game.' });
  });
  test('and then how it went', () => {
    expect(leadOf(today({ set_id: 's' }), again(0))).toMatchObject({ does: 'goOn', set: 's', lead: 'Today’s brilliant move is still open.', about: 'It is from a real game. Rated 1650.' });
    expect(leadOf(today({ set_id: 's', result: 'solved' }), again(0))).toMatchObject({ does: 'another', lead: 'You found today’s brilliant move.' });
    expect(leadOf(today({ set_id: 's', result: 'failed' }), again(0))).toMatchObject({ does: 'another', lead: 'Today’s brilliant move got away.' });
  });
  test('without one it is what comes back, or a question', () => {
    expect(leadOf({ today: null }, again(1)).lead).toBe('A puzzle is waiting to come back.');
    expect(leadOf({ today: null }, again(4)).lead).toBe('4 puzzles are waiting to come back.');
    expect(leadOf({ today: null }, again(0))).toMatchObject({ does: 'pick', lead: 'What do you want to practise?' });
  });
});

test('there is nothing easier than the easiest', () => {
  expect(levelBelow('club')).toBe('beginner');
  expect(levelBelow('new')).toBeNull();
});

test('only what has a puzzle to begin with is offered', () => {
  const starts: PuzzleStarts = { kinds: { underpromotion: START, queen: START }, themes: { fork: START, pin: START } };
  const kinds = [{ kind: 'underpromotion', title: 'Underpromotion', meaning: '', count: 3 }, { kind: 'quiet', title: 'Quiet sacrifice', meaning: '', count: 3 }, { kind: 'queen', title: 'Queen sacrifice', meaning: '', count: 3 }] as BrilliantPage['kinds'];
  expect(kindsOf({ kinds }, starts).map(({ title }) => title)).toEqual(['Queen sacrifice', 'Underpromotion']);
  const rates = [{ theme: 'fork', title: 'Fork', tried: 10, first_try: 7 }] as never;
  expect(ideasOf(starts, rates).map(({ title, end }) => [title, end])).toEqual([['Forks', '7 of 10 right'], ['Pins', null]]);
});

test('of the missed moves the page counts what the set has, and not every one that was missed', () => {
  const missed = { count: 5, moves: [{ puzzle_id: null, game: { opponent: 'example_player' } }, { puzzle_id: 'mine:1:7:missed_chance', game: { opponent: 'example_friend' } }] } as unknown as BrilliantPage['mine']['missed'];
  const words = (count: number, puzzle_id: string) => missedWords({ missed, to_solve: { count, first: { ...START, puzzle_id } } });
  expect(words(2, 'mine:1:7:missed_chance')).toEqual({ title: '2 you could have played', detail: 'The first one is from your game against example_friend' });
  expect(words(1, 'mine:1:7:missed_chance').detail).toBe('It is from your game against example_friend');
  expect(words(1, 'mine:9:7:missed_chance').detail).toBe('Moves you missed, to find now');
});

describe('a set', () => {
  const words = (count: number, attempted: number, solved_first_try = 0, endless = false) => setWords({ count, attempted, solved_first_try, endless });
  test('says how far it is', () => {
    expect([words(10, 0), words(1, 0), words(10, 3), words(10, 10, 7)]).toEqual(['10 puzzles', '1 puzzle', '3 of 10 done', '7 of 10 the first time']);
    expect([words(1, 1, 1), words(1, 1)]).toEqual(['Solved the first time', 'Done']);
  });
  test('or that it has no end', () => expect([words(1, 0, 0, true), words(8, 7, 5, true)]).toEqual(['No end', '7 done, no end']));
  test('of one puzzle that is done is not shown', () => {
    const set = (id: string, count: number, attempted: number, endless = false) => ({ id, count, attempted, endless }) as PuzzleSetSummary;
    expect(setsToShow([set('a', 1, 1), set('b', 1, 0), set('c', 10, 10), set('d', 1, 1, true)]).map(({ id }) => id)).toEqual(['b', 'c', 'd']);
  });
});
