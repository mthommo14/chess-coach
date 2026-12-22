import { barPercent, barText, clocksAt, clockText, firstSentences, graphY, plyName, resultText, scoreText, secondsText, splitVerdict, timeControlText, verdictLine, whenText } from './format';

test('scores are White\'s, in pawns, with mates counted', () => {
  expect(scoreText(35)).toBe('+0.35');
  expect(scoreText(-120)).toBe('-1.20');
  expect(scoreText(0)).toBe('0.00');
  expect(scoreText(9998)).toBe('+M2');
  expect(scoreText(-9999)).toBe('-M1');
  expect(scoreText(-10000)).toBe('Black mates');
  expect(scoreText(null)).toBe('No evaluation');
});

test('the bar and the graph keep the extremes for a mate', () => {
  expect(barPercent(0)).toBe(50);
  expect(barPercent(5000)).toBe(94);
  expect(barPercent(9998)).toBe(100);
  expect(barPercent(-9998)).toBe(0);
  expect([0, -42, 994, 995, -1930, 9997].map(barText)).toEqual(['0.0', '0.4', '9.9', '10', '19', 'M3']);
  expect(graphY(0)).toBe(0.5);
  expect(graphY(9998)).toBeLessThan(graphY(5000));
  expect(graphY(-9998)).toBeGreaterThan(graphY(-5000));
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

test('a verdict for the table is a headline and the deciding move', () => {
  expect(verdictLine('In trouble from the opening, then missed one way back. The turn came when you played 42...Qe4: your win chance went from 100% to 2%.')).toEqual({
    head: 'In trouble from the opening, then missed one way back',
    text: 'You played 42...Qe4. Your chance went from 100% to 2%.',
    turn: { mine: true, from: 100, to: 2 },
  });
  expect(verdictLine('Winning, then lost it. The turn came when they played 7.Bxg8: their win chance went from 97% to 38%.')).toEqual({
    head: 'Winning, then lost it',
    text: 'They played 7.Bxg8. Their chance went from 97% to 38%.',
    turn: { mine: false, from: 97, to: 38 },
  });
  expect(verdictLine('Winning, then only drew.').head).toBe('Winning, then only drew');
  expect(verdictLine('Level draw.')).toEqual({ head: 'Level draw', text: '', turn: null });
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
