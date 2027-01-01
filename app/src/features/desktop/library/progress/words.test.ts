import type { ProgressMistake, ProgressReport, PuzzleStarts } from '@/api/types';

import { accuracyWords, costWords, countedOnly, daysWords, factsOf, ideasOf, latelyWords, leadOf, lookWords, lostWords, mistakesOf, oftenWords, ratesWords, scoreWords, wonShare } from './words';

const mistake = (pattern: string, title: string, set: Partial<ProgressMistake> = {}): ProgressMistake => ({
  pattern,
  title,
  meaning: 'What it is.',
  count: 40,
  games: 31,
  points_lost: 9,
  share_of_loss: 0.19,
  often: [],
  newest: { game_id: 'g', ply: 29 },
  board: null,
  ...set,
});
const hanging = mistake('left_piece_hanging', 'Left a piece hanging');
const tactic = mistake('missed_tactic', 'Missed a tactic', { games: 27 });
const report = (set: Partial<ProgressReport> = {}): ProgressReport => ({
  analysed_games: 230,
  games_needed: 20,
  time_class: 'rapid',
  mistakes: [tactic, hanging],
  trend: { pattern: 'left_piece_hanging', title: 'Left a piece hanging', games_needed: 20, analysed: 230, recent: { games: 20, affected: 6 }, previous: { games: 20, affected: 9 } },
  over_time: { games_each: 20, blocks: [], change: null, says: null },
  games: [],
  beginnings: [],
  lost_in: { games: 0, parts: [] },
  puzzles: { tried: 0, first_try: 0, rate: null, enough: 10, themes: [] },
  lessons: { lines: 0, learned: 0, due: [], next_due_at: null },
  days_in_a_row: 0,
  ...set,
});
const trend = (recent: number, previous: number | null) => ({ ...report().trend!, recent: { games: 20, affected: recent }, previous: previous === null ? null : { games: 20, affected: previous } });

describe('the first sentence', () => {
  test('says the two counts, and that they can be luck', () => {
    expect(leadOf(report(), 400, 412, 230, 'chess.com')).toEqual({
      lead: 'You left a piece hanging in 6 of your last 20 games.',
      about: 'It was 9 of the 20 before. That can still be luck.',
      does: 'work',
      mistake: hanging,
    });
  });

  test('leaves luck out only where chance is very unlikely to be all of it', () => {
    const about = (recent: number, previous: number) => leadOf(report({ trend: trend(recent, previous) }), 400, 412, 230, 'chess.com').about;
    expect(about(4, 11)).toBe('It was 11 of the 20 before. That can still be luck.');
    expect(about(4, 12)).toBe('It was 12 of the 20 before.');
    expect(about(12, 4)).toBe('It was 4 of the 20 before.');
    expect(about(2, 0)).toBe('It was none of the 20 before. That can still be luck.');
  });

  test('the same as before is neither luck nor a change', () => {
    expect(leadOf(report({ trend: trend(6, 6) }), 400, 412, 230, 'chess.com').about).toBe('It was 6 of the 20 before as well.');
  });

  test('none and all are words', () => {
    expect(leadOf(report({ trend: trend(0, 5) }), 400, 412, 230, 'chess.com').lead).toBe('You left a piece hanging in none of your last 20 games.');
    expect(leadOf(report({ trend: trend(20, 5) }), 400, 412, 230, 'chess.com').lead).toBe('You left a piece hanging in all of your last 20 games.');
  });

  test('claims nothing from one group', () => {
    expect(leadOf(report({ analysed_games: 26, trend: trend(6, null) }), 400, 412, 230, 'chess.com').about).toBe('There are no 20 before them yet to compare with.');
  });

  test('below twenty games there is a hint and no pattern', () => {
    const few = report({ analysed_games: 12, mistakes: [mistake('left_piece_hanging', 'Left a piece hanging', { games: 4 })], trend: { ...report().trend!, recent: null, previous: null } });
    expect(leadOf(few, 400, 412, 230, 'chess.com')).toMatchObject({ lead: '12 of the 20 games it takes to see a pattern.', about: 'A first hint: you left a piece hanging in 4 of them. That can still be luck.', does: 'look' });
    expect(leadOf({ ...few, mistakes: [], trend: null }, 400, 412, 230, 'chess.com').about).toBe('I have found no costly mistake in them so far.');
  });

  test('without games it says how to begin', () => {
    const none = report({ analysed_games: 0, mistakes: [], trend: null });
    expect(leadOf(none, 0, 0, 0, null)).toEqual({ lead: 'No games to count yet.', about: 'I show here what costs you most, once your own games are here. Those against Stockfish do not count.', does: 'begin', mistake: null });
    expect(leadOf(none, 5, 5, 0, 'chess.com')).toMatchObject({ lead: 'I have not looked at your games yet.', does: 'look' });
    expect(leadOf(none, 1, 1, 0, 'chess.com').lead).toBe('I have not looked at your game yet.');
    expect(leadOf(none, 5, 40, 12, 'chess.com').lead).toBe('I have not looked at your rapid games yet.');
    expect(leadOf({ ...none, time_class: 'daily' }, 0, 40, 12, 'chess.com')).toMatchObject({ lead: 'There are no daily games here yet.', does: 'kind' });
    expect(leadOf({ ...none, time_class: 'daily' }, 0, 40, 12, 'lichess').lead).toBe('There are no correspondence games here yet.');
  });

  test('where no games can come it speaks of the puzzles, which count there', () => {
    const none = report({ analysed_games: 0, mistakes: [], trend: null });
    expect(leadOf(none, 0, 0, 0, null, false)).toEqual({ lead: 'Your puzzles count here.', about: 'With each one you solve I see better which ideas you know. Games against Stockfish do not count.', does: 'begin', mistake: null });
    expect(leadOf(report(), 400, 412, 230, 'chess.com', false).lead).toBe('You left a piece hanging in 6 of your last 20 games.');
  });

  test('somebody whose games have no costly mistake is told so', () => {
    expect(leadOf(report({ mistakes: [], trend: null }), 400, 412, 230, 'chess.com')).toMatchObject({ lead: 'I found no costly mistake in the 230 games I have looked at.', mistake: null });
  });

  test('games of another kind that were looked at are not in these numbers', () => {
    expect(countedOnly(report(), { analysed_games: 260, site: 'chess.com' })).toBe('Only your rapid games count here.');
    expect(countedOnly(report(), { analysed_games: 230, site: 'chess.com' })).toBeNull();
    expect(countedOnly(report(), null)).toBeNull();
  });
});

test('the button says how many games would be looked at', () => {
  expect([lookWords(5, 0, 5), lookWords(1, 0, 1), lookWords(20, 0, 412), lookWords(1, 0, 9), lookWords(8, 12, 412)]).toEqual(['Look at them', 'Look at it', 'Look at the newest 20', 'Look at the newest', 'Look at 8 more']);
});

describe('accuracy', () => {
  const block = (to: string, accuracy: number, margin: number) => ({ from: `${to}-from`, to, games: 20, accuracy, margin, mistakes_per_game: 3, affected: 6 });
  const blocks = [block('2026-09-02T10:00:00Z', 71.4, 3.1), block('2026-12-19T10:00:00Z', 74, 2.8)];

  test('what is said of it is word for word the server’s', () => {
    const says = 'Your last 20 games were 2.6 points more accurate than the 20 before. That is within what chance does.';
    expect(accuracyWords({ games_each: 20, blocks, change: 'unclear', says }, 44)).toBe(says);
  });

  test('one group is only itself, and fewer games say what is missing', () => {
    expect(accuracyWords({ games_each: 20, blocks: [blocks[0]!], change: null, says: null }, 26)).toBe('Your last 20 games were 71 accurate on average, give or take 3. There are no 20 before them yet to compare with.');
    const few = { games_each: 20, blocks: [], change: null, says: null };
    expect(accuracyWords(few, 7)).toBe('The average is drawn from 20 games on, and there are 7 so far.');
    expect(accuracyWords(few, 1)).toBe('The average is drawn from 20 games on, and there is one so far.');
  });
});

describe('openings and phases', () => {
  test('how the games went, in words and as a share', () => {
    expect(scoreWords({ won: 219, drew: 18, lost: 165 })).toBe('219 won, 18 drawn, 165 lost');
    expect(scoreWords({ won: 28, drew: 0, lost: 25 })).toBe('28 won, 25 lost');
    expect(wonShare({ won: 219, games: 402 })).toBe('54%');
  });

  test('a few lost games can be luck', () => {
    expect(lostWords(21, 20)).toBe('21 lost games that turned on one move.');
    expect(lostWords(7, 20)).toBe('Only 7 lost games that turned on one move so far, so this can still be luck.');
    expect(lostWords(1, 20)).toBe('Only one lost game that turned on one move so far, so this can still be luck.');
  });
});

describe('the mistakes of the last games', () => {
  const few = { pattern: 'left_piece_hanging', count: 5, games: 4, points_lost: 1.1, share_of_loss: 0.4 };
  const lately = [{ games: 10, mistakes: [few] }, { games: 20, mistakes: [] }];

  test('have their own numbers and order, and the title and the board of the whole report', () => {
    expect(mistakesOf(report({ lately }), 10)).toEqual({ mistakes: [{ ...hanging, ...few }], games: 10 });
    expect(mistakesOf(report({ lately }), 20)).toEqual({ mistakes: [], games: 20 });
  });

  test('are all of them when nothing is picked, and from an older backend', () => {
    const all = { mistakes: [tactic, hanging], games: 230 };
    expect(mistakesOf(report({ lately }), null)).toEqual(all);
    expect(mistakesOf(report(), 10)).toEqual(all);
  });

  test('say when there are none, and when the games are too few', () => {
    expect(latelyWords(0, 10, 20)).toBe('No costly mistake in your last 10 games.');
    expect(latelyWords(3, 10, 20)).toBe('Only 10 games, so this is a first hint and can still be luck.');
    expect(latelyWords(3, 20, 20)).toBeNull();
  });
});

describe('a mistake', () => {
  test('how often it was', () => {
    expect(oftenWords(hanging, 230)).toBe('In 31 of 230 games');
    expect(costWords(hanging, 230)).toBe('In 31 of 230 games, 19% of what you gave away');
    expect(costWords({ ...hanging, share_of_loss: 0.004 }, 230)).toBe('In 31 of 230 games');
  });

  test('what it cost and when it happens, without what its name says already', () => {
    const slipped = mistake('quiet_mistake', 'Slipped in the middlegame', {
      count: 41,
      games: 26,
      share_of_loss: 0.152,
      often: [{ context: 'middlegame', count: 41 }, { context: 'after_a_long_think', count: 19 }, { context: 'while_ahead', count: 17 }, { context: 'right_after_their_mistake', count: 15 }],
    });
    expect(factsOf(slipped, 44, 'rapid')).toEqual([
      '41 times, in 26 of the 44 rapid games I have looked at.',
      'That is 15% of all the win chance your mistakes gave away.',
      'Of these, 19 came after a long think and 17 while you were ahead.',
    ]);
  });

  test('of a few there is nothing to say about when', () => {
    const few = mistake('missed_mate', 'Missed a forced mate', { count: 2, games: 2, share_of_loss: 0.004, often: [{ context: 'while_ahead', count: 1 }] });
    expect(factsOf(few, 44, 'blitz')).toEqual(['2 times, in 2 of the 44 blitz games I have looked at.']);
  });
});

describe('puzzles by idea', () => {
  const start = { puzzle_id: 'lichess:1', fen: '8/8/8/8/8/8/8/K1k5 w - - 0 1', orientation: 'white', rating: 1100, last_move: null } as const;
  const starts: PuzzleStarts = { kinds: {}, themes: { fork: start, pin: start, middlegame: start } };

  const none: PuzzleStarts = { kinds: {}, themes: {} };

  test('a share only of enough of them, and only of ideas that have a name and a puzzle to begin with', () => {
    const themes = [
      { theme: 'fork', title: 'Fork', tried: 12, first_try: 5, rate: 0.42 },
      { theme: 'middlegame', title: 'Middlegame', tried: 11, first_try: 5, rate: 0.45 },
      { theme: 'pin', title: 'Pin', tried: 3, first_try: 0, rate: null },
      { theme: 'skewer', title: 'Skewer', tried: 3, first_try: 0, rate: null },
    ];
    expect(ideasOf({ themes }, starts)).toEqual([
      { id: 'theme:fork', theme: 'fork', title: 'Forks', detail: '5 of 12 the first time', start },
      { id: 'theme:pin', theme: 'pin', title: 'Pins', detail: '3 tried so far', start },
    ]);
    expect(ideasOf({ themes }, none)).toEqual([]);
    expect(ideasOf({ themes }, null)).toEqual([]);
  });
});

test('days in a row are looked back on from two', () => {
  expect(daysWords(0)).toBeNull();
  expect(daysWords(1)).toBeNull();
  expect(daysWords(4)).toBe('You have been here 4 days in a row.');
});

test('puzzles that ended with another good move are counted beside the others', () => {
  const some = { tried: 20, first_try: 14, rate: 0.7, enough: 10, themes: [] };
  expect(ratesWords(some)).toBe('14 of 20 the first time');
  expect(ratesWords({ ...some, good: 2 })).toBe('14 of 20 the first time, and a good move in 2 more');
  expect(ratesWords({ ...some, tried: 4, rate: null, good: 1 })).toBe('4 puzzles so far, and a good move in 1 more');
});
