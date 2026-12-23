import { barPercent, barText, dayText, evaluationNumber, evaluationWords, firstSentences, hintText, lineText, outcomeText, plyName, sayMove, scoreText, timeText } from './format';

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

test('an evaluation in words, by how full the bar is', () => {
  expect([0, 74, -75, 229, -230, 512, 515, -9997, 10000].map(evaluationWords)).toEqual([
    'Level', 'Level', 'Black is a little better', 'White is a little better', 'Black is better', 'White is better', 'White is winning', 'Black mates in 3', 'Checkmate',
  ]);
});

test('an evaluation as a number has one decimal and a true minus sign', () => {
  expect([42, -221, 4, -4, 0, 9997, -9998, -10000].map(evaluationNumber)).toEqual(['+0.4', '−2.2', '0.0', '0.0', '0.0', 'Mate in 3', 'Mate in 2', 'Checkmate']);
});

test('how a game went, in words', () => {
  expect(outcomeText('lost', 'example_friend')).toBe('Lost to example_friend');
  expect(outcomeText('drew', 'Alex')).toBe('Drew with Alex');
});

test('moves are read out as words', () => {
  expect(['Nf3', 'Nxf7+', 'exd5', 'Nbd2', 'R1e2', 'e8=Q#', 'O-O', 'O-O-O+', 'e4', '1-0'].map(sayMove)).toEqual([
    'knight f3', 'knight takes f7, check', 'pawn e takes d5', 'knight b d2', 'rook 1 e2', 'pawn e8, becomes a queen, checkmate',
    'castles kingside', 'castles queenside, check', 'pawn e4', '1-0',
  ]);
});
