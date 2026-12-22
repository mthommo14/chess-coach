import { analysisTime, moreToAnalyse } from './coverage';

const NOW = Date.parse('2026-12-20T12:00:00Z');
/** Games that ended this many days ago; the ones listed in `done` are analysed. */
const games = (ages: readonly number[], done: readonly number[] = []) =>
  ages.map((age) => ({ ended_at: new Date(NOW - age * 86_400_000).toISOString(), analysed: done.includes(age) }));

describe('how far back to analyse', () => {
  it('goes just far enough for the games that are missing, and counts all it takes in', () => {
    const list = games([0.5, 1.2, 3.1, 3.4, 3.8, 9], [0.5, 1.2]);
    expect(moreToAnalyse(list, 18, 20, NOW)).toEqual({ days: 4, games: 3 });
  });

  it('takes what there is when there are too few, and as many again once there are enough', () => {
    expect(moreToAnalyse(games([2.5, 6.5]), 0, 20, NOW)).toEqual({ days: 7, games: 2 });
    expect(moreToAnalyse(games([1.5, 2.5, 3.5]), 2, 2, NOW)).toEqual({ days: 3, games: 2 });
  });

  it('offers nothing when all are analysed or out of reach', () => {
    expect(moreToAnalyse(games([1, 2], [1, 2]), 2, 20, NOW)).toBeNull();
    expect(moreToAnalyse(games([400]), 0, 20, NOW)).toBeNull();
  });

  it('says how long it takes', () => {
    expect([1, 13, 89, 91, 150].map(analysisTime)).toEqual(['about a minute', 'about 13 minutes', 'about 89 minutes', 'about 2 hours', 'about 3 hours']);
  });
});
