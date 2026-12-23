import { barPercent, barText, dayText, firstSentences, hintText, lineText, plyName, scoreText, timeText } from './format';

test('scores are White\'s, in pawns, with mates counted', () => {
  expect(scoreText(35)).toBe('+0.35');
  expect(scoreText(-120)).toBe('−1.20');
  expect(scoreText(0)).toBe('0.00');
  expect(scoreText(9998)).toBe('+M2');
  expect(scoreText(-9999)).toBe('−M1');
  expect(scoreText(-10000)).toBe('Black mates');
  expect(scoreText(null)).toBe('No evaluation');
});

test('the bar and the graph fill as the design has them, and only a mate fills them whole', () => {
  expect(barPercent(0)).toBe(50);
  expect(barPercent(-586)).toBeCloseTo(17.0, 1);
  expect(barPercent(586)).toBeCloseTo(83.0, 1);
  expect(barPercent(5000)).toBe(98);
  expect(barPercent(9998)).toBe(100);
  expect(barPercent(-9998)).toBe(0);
  expect([0, -42, 994, 995, -1930, 9997].map(barText)).toEqual(['0.0', '0.4', '9.9', '10', '19', 'M3']);
});

test('a line starts with the number of its first move, whichever side plays it', () => {
  const black = 'r1b1r1k1/ppq2ppp/2p5/4n3/3Q4/1B4P1/PPP1NP1P/R3R1K1 b - - 0 19';
  expect(lineText(black, [{ san: 'Nf3+' }, { san: 'Kg2' }, { san: 'Nxd4' }, { san: 'Nxd4' }])).toBe('19... Nf3+ 20. Kg2 Nxd4 21. Nxd4');
  expect(lineText('8/8/8/8/8/8/8/K6k w - - 0 3', [{ san: 'Kb2' }, { san: 'Kg2' }, { san: 'Kc3' }], 2)).toBe('3. Kb2 Kg2');
});

test('time controls', () => {
  expect(['600', '900+10', '30', '90', '1/259200', '1/86400'].map(timeText)).toEqual(['10 min', '15 + 10', '30 s', '1.5 min', '3 days', '1 day']);
  expect(timeText(null)).toBe('');
});

test('days are Perth\'s, and named for two of them', () => {
  const now = new Date('2026-12-22T04:00:00Z');
  expect(dayText('2026-12-22T01:00:00Z', now)).toBe('Today');
  expect(dayText('2026-12-20T17:00:00Z', now)).toBe('Yesterday');
  expect(dayText('2026-12-16T10:00:00Z', now)).toBe('16 December');
  expect(dayText('2025-05-03T10:00:00Z', now)).toBe('3 May 2025');
});

test('moves by their number', () => {
  expect(plyName(13, 'Nd5#')).toBe('7.Nd5#');
  expect(plyName(12, 'Ke7')).toBe('6...Ke7');
});

test('the first sentences of a text are not cut at a move number', () => {
  expect(firstSentences('The Vienna Gambit plays 3.f4 early. It wins space. Learn it first.', 2)).toBe('The Vienna Gambit plays 3.f4 early. It wins space.');
  expect(firstSentences('One sentence.', 2)).toBe('One sentence.');
});

test('a hint names the piece', () => {
  const fen = '4k3/8/8/8/8/5N2/8/4K3 w - - 0 1';
  expect(hintText(fen, 'f3')).toBe('Look at your knight on f3.');
  expect(hintText(fen, 'e1')).toBe('Look at your king.');
});
