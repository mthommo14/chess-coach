import type { BrilliantPage, Puzzle, PuzzleSetSummary, PuzzleStart, PuzzleStarts } from '@/api/types';

import { MOTIFS } from '../../themes';
import { cameOf, howOften, ideasOf, kindsOf, leadOf, levelBelow, missedWords, puzzleName, puzzleWords, setAct, setAtHand, setLead, setsToShow, setWords, tenAround } from './words';

const START: PuzzleStart = { puzzle_id: 'lichess:a', fen: '8/8/8/8/8/8/8/K6k w - - 0 1', orientation: 'white', rating: 1650, last_move: 'h2h1' };
const today = (change: object = {}): Pick<BrilliantPage, 'today'> => ({ today: { ...START, date: '2026-12-24', set_id: null, result: null, ...change } });

describe('the set at hand', () => {
  const set = (id: string, count: number, attempted: number, more: object = {}) => ({ id, count, attempted, ...more }) as PuzzleSetSummary;
  test('is the one that is begun, then one from the games of the player, then the newest', () => {
    const [fresh, mine, begun] = [set('new', 8, 0), set('mine', 10, 0, { mine: 4 }), set('begun', 10, 3)];
    expect(setAtHand([fresh, mine, begun])!.id).toBe('begun');
    expect(setAtHand([fresh, mine])!.id).toBe('mine');
    expect(setAtHand([fresh])!.id).toBe('new');
  });
  test('is none that is over, that has no end, or that is one puzzle by itself', () => expect(setAtHand([set('a', 10, 10), set('b', 4, 2, { endless: true }), set('c', 1, 0)])).toBeNull());
  test('says how far it is and what it is made of', () => {
    const about = { title: 'Missed captures', rationale: '4 from your own games.' };
    expect(setLead(about, 10, 0, 0)).toEqual({ lead: '10 puzzles are waiting for you.', about: 'Missed captures. 4 from your own games.' });
    expect(setLead(about, 10, 3, 2).lead).toBe('3 of 10 done, 2 right the first time.');
    expect(setLead(about, 10, 3, 3).lead).toBe('3 of 10 done, all right the first time.');
    expect(setLead(about, 10, 1, 0).lead).toBe('1 of 10 done, none right the first time.');
    expect(setLead({ title: 'Forks', rationale: '' }, 10, 1, 1)).toEqual({ lead: '1 of 10 done, and right the first time.', about: 'Forks' });
  });
  test('shows ten puzzles of a long one, with the next one among them', () => {
    expect([tenAround(8, 0), tenAround(10, 9), tenAround(23, 13), tenAround(23, 22)]).toEqual([[0, 8], [0, 10], [10, 20], [20, 23]]);
  });
});

describe('a puzzle of a set', () => {
  const own = { game: { opponent: 'example_friend', move_no: 21 }, rating: null } as Puzzle;
  const library = { game: null, rating: 1217 } as Puzzle;
  const went = (result: 'solved' | 'good' | 'failed' | 'skipped', firstTry: boolean) => ({ result, firstTry, mistakes: 0, hints: 0 });
  test('is called after its game or how hard it is, and never by its answer', () => {
    expect([puzzleName(own, 0), puzzleName(library, 1), puzzleName({ game: null, rating: null }, 2)]).toEqual(['Against example_friend', 'Rated 1217', 'Puzzle 3']);
    expect(puzzleWords(own, 0, 10, undefined)).toBe('Number 1 of 10. From your game against example_friend, move 21.');
    expect(puzzleWords(library, 3, 10, undefined)).toBe('Number 4 of 10. Rated 1217.');
  });
  test('says how it went', () => {
    expect([cameOf(undefined), cameOf(went('solved', true)), cameOf(went('solved', false)), cameOf(went('failed', false)), cameOf(went('skipped', false)), cameOf(went('good', false))]).toEqual([undefined, 'right', 'wrong', 'wrong', undefined, 'good']);
    expect(puzzleWords(library, 3, 10, went('solved', true))).toBe('Number 4 of 10. You found it the first time.');
    expect(puzzleWords(library, 3, 10, went('good', false))).toBe('Number 4 of 10. You found a good move, and there is a better one.');
    expect(puzzleWords(library, 3, 10, went('skipped', false))).toBe('Number 4 of 10. Rated 1217. You skipped it.');
  });
});

describe('without a set the page begins with today', () => {
  test('the brilliant move of the day says who gives something away and not what', () => {
    expect(leadOf(today(), { due: 3 })).toEqual({ lead: 'White gives something away here, and it works.', about: 'Today’s brilliant move, from a real game. Rated 1650.' });
    expect(leadOf(today({ orientation: 'black', rating: null }), { due: 0 })).toEqual({ lead: 'Black gives something away here, and it works.', about: 'Today’s brilliant move, from a real game.' });
  });
  test('and then how it went', () => {
    expect(leadOf(today({ set_id: 's' }), { due: 0 })).toEqual({ lead: 'Today’s brilliant move is still open.', about: 'It is from a real game. Rated 1650.' });
    expect(leadOf(today({ set_id: 's', result: 'solved' }), { due: 0 }).lead).toBe('You found today’s brilliant move.');
    expect(leadOf(today({ set_id: 's', result: 'good' }), { due: 0 }).lead).toBe('You found a good move, and not yet the brilliant one.');
    expect(leadOf(today({ set_id: 's', result: 'failed' }), { due: 0 })).toEqual({ lead: 'Today’s brilliant move got away.', about: 'It comes back until you know it. There are others now.' });
  });
  test('without one it is what comes back, or a question', () => {
    expect(leadOf({ today: null }, { due: 1 }).lead).toBe('A puzzle is waiting to come back.');
    expect(leadOf({ today: null }, { due: 4 }).lead).toBe('4 puzzles are waiting to come back.');
    expect(leadOf({ today: null }, { due: 0 }).lead).toBe('What do you want to practise?');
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
  expect(ideasOf(MOTIFS, starts, rates).map(({ title, end, note }) => [title, end, note])).toEqual([['Forks', '7 of 10 right', 'tactics/fork'], ['Pins', null, 'tactics/pin']]);
});

test('of the missed moves the page counts what the set has, and not every one that was missed', () => {
  const missed = { count: 5, moves: [{ puzzle_id: null, game: { opponent: 'example_player' } }, { puzzle_id: 'mine:1:7:missed_chance', game: { opponent: 'example_friend' } }] } as unknown as BrilliantPage['mine']['missed'];
  const words = (count: number, puzzle_id: string) => missedWords({ missed, to_solve: { count, first: { ...START, puzzle_id } } });
  expect(words(2, 'mine:1:7:missed_chance')).toEqual({ title: '2 brilliant moves you missed', detail: 'The first one is from your game against example_friend' });
  expect(words(1, 'mine:1:7:missed_chance')).toEqual({ title: '1 brilliant move you missed', detail: 'It is from your game against example_friend' });
  expect(words(1, 'mine:9:7:missed_chance').detail).toBe('Find them now');
});

test('how often a mistake was made is counted in words', () => {
  expect([howOften({ count: 1, games: 1 }), howOften({ count: 2, games: 2 }), howOften({ count: 30, games: 20 })]).toEqual(['Once in one game', 'Twice in 2 games', '30 times in 20 games']);
});

describe('a set', () => {
  const words = (count: number, attempted: number, solved_first_try = 0, endless = false) => setWords({ count, attempted, solved_first_try, endless });
  test('says how far it is', () => {
    expect([words(10, 0), words(1, 0), words(10, 3), words(10, 10, 7)]).toEqual(['10 puzzles', '1 puzzle', '3 of 10 done', '7 of 10 the first time']);
    expect([words(1, 1, 1), words(1, 1)]).toEqual(['Solved the first time', 'Done']);
    expect(setWords({ count: 1, attempted: 1, solved_first_try: 0, good: 1 })).toBe('Ended with a good move');
    expect(setWords({ count: 10, attempted: 10, solved_first_try: 7, good: 1 })).toBe('7 the first time, a good move in 1 more, 10 in all');
    expect(setWords({ count: 3, attempted: 3, solved_first_try: 0, good: 3 })).toBe('A good move in all of them');
  });
  test('or that it has no end', () => expect([words(1, 0, 0, true), words(8, 7, 5, true)]).toEqual(['No end', '7 done, no end']));
  test('and what pressing it does', () => {
    const act = (count: number, attempted: number, endless = false) => setAct({ count, attempted, endless });
    expect([act(10, 0), act(10, 3), act(10, 10), act(8, 8, true)]).toEqual(['Begin', 'Go on', 'Look at it again', 'Go on']);
  });
  test('of one puzzle that is done is not shown', () => {
    const set = (id: string, count: number, attempted: number, endless = false) => ({ id, count, attempted, endless }) as PuzzleSetSummary;
    expect(setsToShow([set('a', 1, 1), set('b', 1, 0), set('c', 10, 10), set('d', 1, 1, true)]).map(({ id }) => id)).toEqual(['b', 'c', 'd']);
  });
});
