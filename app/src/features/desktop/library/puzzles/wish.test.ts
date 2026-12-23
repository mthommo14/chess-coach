import { NO_END, requestOf, type Wish } from './wish';

const ANY: Wish = { source: 'mix', about: '', level: '', count: 10 };

test('what was picked is what is asked for', () => {
  expect(requestOf(ANY)).toEqual({ count: 10, source: 'mix' });
  expect(requestOf({ ...ANY, about: 'theme:fork', level: 'club' })).toEqual({ count: 10, source: 'mix', theme: 'fork', level: 'club' });
  expect(requestOf({ ...ANY, about: 'brilliant:queen' })).toEqual({ count: 10, source: 'mix', brilliant: 'queen' });
  expect(requestOf({ ...ANY, about: 'pattern:missed_mate' })).toEqual({ count: 10, source: 'mix', pattern: 'missed_mate' });
});

test('a level is not asked of the player’s own games, whose puzzles have no rating', () => {
  expect(requestOf({ ...ANY, source: 'mine', level: 'strong' })).toEqual({ count: 10, source: 'mine' });
});

test('one after another has no number', () => {
  expect(requestOf({ ...ANY, count: NO_END })).toEqual({ count: 1, source: 'mix', endless: true });
});
