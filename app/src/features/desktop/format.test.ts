import { agoText, barPercent, barText, clocksAt, clockText, dayText, familyOf, firstSentences, graphY, otherGames, plyName, resultText, scoreText, secondsText, setContents, splitVerdict, tallyText, timeControlText, whenText } from './format';

test('scores are White\'s, in pawns, with mates counted', () => {
  expect(scoreText(35)).toBe('+0.35');
  expect(scoreText(-120)).toBe('−1.20');
  expect(scoreText(0)).toBe('0.00');
  expect(scoreText(9998)).toBe('+M2');
  expect(scoreText(-9999)).toBe('−M1');
  expect(scoreText(-10000)).toBe('Black mates');
  expect(scoreText(null)).toBe('No evaluation');
});

test('the bar and the graph show the win chance the text gives', () => {
  // A score of -6.87 is a win chance of 7% in the engine's sentence.
  expect(barPercent(-687)).toBeCloseTo(7.4, 1);
  expect(graphY(-687)).toBeCloseTo(0.926, 3);
  expect(barPercent(150)).toBeCloseTo(63.5, 1);
  expect(barPercent(0)).toBe(50);
  expect(barPercent(5000)).toBe(99);
  expect(barPercent(9998)).toBe(100);
  expect(barPercent(-9998)).toBe(0);
  expect([0, -42, 994, 995, -1930, 9997].map(barText)).toEqual(['0.0', '0.4', '9.9', '10', '19', 'M3']);
  expect(graphY(0)).toBe(0.5);
  expect([5000, 9998, -5000, -9998].map(graphY)).toEqual([0.04, 0.04, 0.96, 0.96]);
});

test('time controls and clocks', () => {
  expect(timeControlText('600')).toBe('10 + 0');
  expect(timeControlText('900+10')).toBe('15 + 10');
  expect(timeControlText('30')).toBe('30s + 0');
  expect(timeControlText('1/259200')).toBe('3 days a move');
  expect(clockText(598.9)).toBe('9:58');
  expect(clockText(3)).toBe('0:03');
  expect(clockText(3725)).toBe('1:02:05');
  expect([0.1, 16.4, 65].map(secondsText)).toEqual(['<1s', '16s', '1m 05s']);
});

test('dates are in Perth time and relative for two days', () => {
  const now = new Date('2026-12-22T09:00:00Z');
  expect(whenText('2026-12-22T02:53:47Z', now)).toBe('Today, 10:53 am');
  expect(whenText('2026-12-21T11:00:00Z', now)).toBe('Yesterday, 7:00 pm');
  expect(whenText('2026-12-21T16:30:00Z', now)).toBe('Today, 12:30 am'); // already the 22nd in Perth
  expect(whenText('2026-12-15T14:03:39Z', now)).toBe('15 Dec, 10:03 pm');
  expect(whenText('2025-12-15T14:03:39Z', now)).toBe('15 Dec 2025, 10:03 pm');
});

test('moves, results and verdicts', () => {
  expect(plyName(13, 'Nd5#')).toBe('7.Nd5#');
  expect(plyName(12, 'Ke7')).toBe('6...Ke7');
  expect(resultText('won', 'black')).toBe('0-1');
  expect(resultText('drew', 'black')).toBe('½-½');
  expect(splitVerdict('Winning, then lost it. The turn came when you played 7.Bxg8: 97% to 38%.')).toEqual({
    head: 'Winning, then lost it',
    rest: 'The turn came when you played 7.Bxg8: 97% to 38%.',
  });
  expect(splitVerdict('Level draw.')).toEqual({ head: 'Level draw', rest: '' });
});

test('games are grouped by day, and the day says how it went', () => {
  const now = new Date('2026-12-22T04:00:00Z');
  expect(dayText('2026-12-22T01:00:00Z', now)).toBe('Today');
  expect(dayText('2026-12-20T17:00:00Z', now)).toBe('Yesterday');
  expect(dayText('2026-12-16T10:00:00Z', now)).toBe('16 December');
  expect(dayText('2025-05-03T10:00:00Z', now)).toBe('3 May 2025');
  expect(tallyText([{ outcome: 'lost' }, { outcome: 'won' }, { outcome: 'lost' }])).toBe('1 win, 2 losses');
  expect(tallyText([{ outcome: 'drew' }])).toBe('1 draw');
});

test('an opening is shortened to its family', () => {
  expect(familyOf('French Defense: Normal Variation')).toBe('French Defense');
  expect(familyOf('Philidor Defense')).toBe('Philidor Defense');
});

test('each side keeps its last known clock', () => {
  const moves = [{ clock_s: 598 }, { clock_s: 597 }, { clock_s: 590 }] as never;
  expect(clocksAt(moves, 0, 600)).toEqual({ white: 600, black: 600 });
  expect(clocksAt(moves, 1, 600)).toEqual({ white: 598, black: 600 });
  expect(clocksAt(moves, 3, 600)).toEqual({ white: 590, black: 597 });
});

test('the first sentences of a text are not cut at a move number', () => {
  expect(firstSentences('The Vienna Gambit plays 3.f4 early. It wins space. Learn it first.', 2)).toBe('The Vienna Gambit plays 3.f4 early. It wins space.');
  expect(firstSentences('One sentence.', 2)).toBe('One sentence.');
});

test('a recent game says how long ago it was, an older one its date', () => {
  const now = new Date('2026-12-22T06:00:00Z');
  expect(agoText('2026-12-22T05:53:00Z', now)).toBe('7m');
  expect(agoText('2026-12-21T16:00:00Z', now)).toBe('14h');
  expect(agoText('2026-12-19T05:00:00Z', now)).toBe('3d');
  expect(agoText('2026-12-02T05:00:00Z', now)).toBe('02 Dec'.replace(/^0/, ''));
});

test('the rest of a day is named after it when the newest game leads the page', () => {
  expect(otherGames('Today')).toBe('Other games today');
  expect(otherGames('Yesterday')).toBe('Other games yesterday');
  expect(otherGames('20 December')).toBe('Other games on 20 December');
});

test('a set says how many puzzles it has once', () => {
  expect(setContents(10, '5 from your own games and 5 from Lichess, rated 1113 to 1351.')).toBe('5 from your own games and 5 from Lichess, rated 1113 to 1351.');
  expect(setContents(8, '8 Lichess puzzles from Vienna Gambit games, rated 1212 to 1414.')).toBe('8 Lichess puzzles from Vienna Gambit games, rated 1212 to 1414.');
  expect(setContents(1, '1 Lichess puzzle, rated 1212.')).toBe('1 Lichess puzzle, rated 1212.');
  // Numbers of something else, or of only some of them, leave the count in place.
  expect(setContents(10, 'From your last 10 games, the most costly first.')).toBe('10 puzzles. From your last 10 games, the most costly first.');
  expect(setContents(10, '4 from your own games and the rest on forks.')).toBe('10 puzzles. 4 from your own games and the rest on forks.');
});
