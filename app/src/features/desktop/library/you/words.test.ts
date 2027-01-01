import type { Job, PlayerDetails } from '@/api/types';

import { dayWords, deleting, detailOf, devicesWords, fetchedWords, fetchingAt, fetchingWords, gamesWords, levelChoices, levelWords, pickedLevel, planWords, removing, sinceWords, unlinking } from './words';

const player: PlayerDetails = {
  id: 'main',
  site: 'chess.com',
  username: 'example_player',
  name: 'Alex',
  time_zone: 'Australia/Perth',
  time_class: 'rapid',
  since: null, games_asked: null, games_of_kind: 400, analysed_of_kind: 226,
  added_here: true,
  level: { name: 'club', source: 'rating', rating: 1134, by_rating: 'club' },
  rating: { site: 'chess.com', time_class: 'rapid', value: 1134 },
  games: 412,
  analysed_games: 230,
  fetched_at: '2026-12-19T12:00:00Z',
  saved: { puzzle_sets: 14, attempts: 120, chats: 9, lessons: 1, notes: 0 },
  job: null,
};
const nobody: PlayerDetails = {
  ...player,
  site: null,
  username: '',
  name: null,
  level: { name: 'beginner', source: 'unknown', rating: 0, by_rating: null },
  rating: null,
  games: 0,
  analysed_games: 0,
  fetched_at: null,
  saved: { puzzle_sets: 0, attempts: 0, chats: 0, lessons: 0, notes: 0 },
};

describe('the level, and where it comes from', () => {
  test('from a rating', () => {
    expect(levelWords(player)).toBe('Club level, from your rapid rating of 1134 on Chess.com.');
  });

  test('said by the player, with the rating beside it only when it says something else', () => {
    expect(levelWords({ ...player, level: { name: 'club', source: 'said', rating: 1134, by_rating: 'club' } })).toBe('Club level, as you told me.');
    expect(levelWords({ ...player, level: { name: 'strong', source: 'said', rating: 1134, by_rating: 'club' } })).toBe('Strong player, as you told me. Your rating on Chess.com would say club level.');
  });

  test('not known yet', () => {
    expect(levelWords(nobody)).toBe('Beginner, until I know better.');
  });

  test('who has a rating can go by it again', () => {
    const [first, ...rest] = levelChoices(player);
    expect(first).toMatchObject({ level: null, label: 'What my rating says', says: 'Club level, from your rapid rating of 1134 on Chess.com' });
    expect(rest.map(({ level }) => level)).toEqual(['new', 'beginner', 'club', 'strong', 'master']);
    expect(levelChoices(nobody).map(({ level }) => level)).toEqual(['new', 'beginner', 'club', 'strong', 'master']);
  });

  test('what is picked is one of the choices, or nothing', () => {
    expect(pickedLevel(player)).toBe(levelChoices(player)[0]!.id);
    expect(pickedLevel({ level: { name: 'new', source: 'said', rating: 0, by_rating: null } })).toBe('new');
    expect(pickedLevel(nobody)).toBeNull();
  });
});

describe('their games', () => {
  test('how many are here, and how many were looked at', () => {
    expect(gamesWords(player)).toBe('412 games are here, and I have looked at 230 of them.');
    expect(gamesWords({ ...player, games: 2300, analysed_games: 2300 })).toBe('2,300 games are here, and I have looked at all of them.');
    expect(gamesWords({ ...player, analysed_games: 0 })).toBe('412 games are here, and I have looked at none of them.');
    expect(gamesWords({ ...player, games: 1, analysed_games: 1 })).toBe('1 game is here, and I have looked at it.');
    expect(gamesWords({ ...player, games: 1, analysed_games: 0 })).toBe('1 game is here, and I have not looked at it yet.');
  });

  test('none is said only of an account', () => {
    expect(gamesWords({ ...player, games: 0, analysed_games: 0 })).toBe('None of your games are here yet.');
    expect(gamesWords(nobody)).toBeNull();
  });

  test('when they were last fetched', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    expect(fetchedWords(null, now)).toBe('Not fetched yet');
    expect(fetchedWords('2026-12-21T11:00:00Z', now)).toBe('Last fetched today');
    expect(fetchedWords('2026-12-10T11:00:00Z', now)).toBe('Last fetched on 10 December');
  });

  test('how far the look for new ones is, and what went wrong with it', () => {
    const job = { kind: 'refresh', status: 'running', step: 'Analysing', done: 2, total: 9, error: null } as Job;
    expect(fetchingWords(job, player.fetched_at)).toBe('Analysing, 2 of 9');
    expect(fetchingWords({ ...job, status: 'failed', error: 'Chess.com is not answering.' }, player.fetched_at)).toBe('Chess.com is not answering.');
    expect(fetchingWords(null, null)).toBe('Not fetched yet');
  });
});

describe('several players', () => {
  test('beside a name stands what the name alone does not say', () => {
    expect(detailOf(player)).toBe('example_player on Chess.com');
    expect(detailOf({ ...player, name: null })).toBe('Chess.com');
    expect(detailOf(nobody)).toBe('Without an account');
  });

  test('removing says what goes, and leaves out what is not there', () => {
    expect(removing({ ...player, name: 'example_friend' })).toEqual({
      asks: 'Remove example_friend?',
      says: 'Their 412 games, 14 puzzle sets, 1 lesson and 9 conversations leave ChessBrain. Nothing is erased, and you can bring them back on this page.',
    });
    expect(removing({ ...player, games: 1, saved: nobody.saved }).says).toBe('Their 1 game leaves ChessBrain. Nothing is erased, and you can bring them back on this page.');
    expect(removing(nobody)).toEqual({ asks: 'Remove this player?', says: 'They have nothing saved here yet. You can bring them back on this page.' });
  });
});

describe('the account on the hosted copy', () => {
  const now = Date.parse('2026-12-27T07:00:00Z');

  test('says when the games were fetched, to the minute, on the clock of the player', () => {
    expect(fetchingAt(null, '2026-12-27T06:20:00Z', 'Australia/Perth', now)).toBe('Last fetched today at 14:20');
    expect(fetchingAt(null, '2026-12-26T06:20:00Z', 'Australia/Perth', now)).toBe('Last fetched yesterday at 14:20');
    expect(fetchingAt(null, null, 'Australia/Perth', now)).toBe('Not fetched yet');
  });

  test('counts the other browsers, and not this one', () => {
    expect([devicesWords(2), devicesWords(4)]).toEqual(['You are signed in on one', 'You are signed in on 3']);
  });

  test('says from which day on the games are here', () => {
    expect([sinceWords('2026-09-27'), sinceWords(null)]).toEqual(['From 27 September 2026 on', 'All that were fetched']);
    expect(sinceWords('2007-01-01')).toBe('All there are');
  });

  test('unlinking says what goes and what stays', () => {
    expect(unlinking(player)).toEqual({ asks: 'Unlink example_player?', says: 'Its 412 games leave ChessBrain, with the puzzles and the numbers made from them. Our talks stay.' });
    expect(unlinking({ ...player, games: 1 }).says).toBe('Its 1 game leaves ChessBrain, with the puzzles and the numbers made from it. Our talks stay.');
    expect(unlinking({ ...player, games: 0 }).says).toBe('Nothing of it is here yet. Our talks stay.');
  });

  test('deleting says everything that goes, and leaves out what is not there', () => {
    expect(deleting(player)).toBe('This erases 412 games, 14 sets of puzzles, 1 lesson and 9 talks, and your email address. Nobody can bring them back.');
    expect(deleting(nobody)).toBe('This erases your email address and everything you did here. Nobody can bring it back.');
  });
});

describe('a plan that is kept', () => {
  const days = [{ on: '2026-12-25', what: 'Rest' }, { on: '2026-12-26', what: 'Tactics' }];

  it('names a day, whatever time zone the reader is in', () => {
    expect(dayWords('2026-12-26')).toBe('Saturday 26 December');
  });

  it('says what it has for today, or when it begins or ended', () => {
    expect(planWords({ days, today: '2026-12-26' })).toBe('Today: Tactics');
    expect(planWords({ days, today: '2026-12-24' })).toBe('Begins on Friday 25 December');
    expect(planWords({ days, today: '2026-12-27' })).toBe('Ended on Saturday 26 December');
  });
});
