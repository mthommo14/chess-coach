import { barPercent, chanceOf, chanceWords, dayText, evaluationWords, firstSentences, lowerFirst, onDay, outcomeText, plainName, plyName, sayMove, scoreFor, upperFirst, winChance } from './format';

test('the bar and the graph fill by the chance to win, and only a mate fills them whole', () => {
  expect(barPercent(0)).toBe(50);
  expect(barPercent(-431)).toBeCloseTo(17.0, 1);
  expect(barPercent(431)).toBeCloseTo(83.0, 1);
  expect(barPercent(5000)).toBe(99);
  expect(barPercent(9998)).toBe(100);
  expect(barPercent(-9998)).toBe(0);
});

test('the chances of both sides come to 100, by the formula of the server, and only a mate is 100 and 0', () => {
  // stockfish.win_pct(100), of -100 and of 300.
  expect([winChance(100), winChance(-100), winChance(300)].map((one) => one.toFixed(4))).toEqual(['59.1026', '40.8974', '75.1126']);
  expect([0, 13, 14, 136, -136, 1300, -8999, 9997, -9998, 10000, -10000].map((cp) => Object.values(chanceOf(cp)))).toEqual([
    [50, 50], [51, 49], [51, 49], [62, 38], [38, 62], [99, 1], [1, 99], [100, 0], [0, 100], [100, 0], [0, 100],
  ]);
  const all = Array.from({ length: 99 }, (_, at) => at + 1);
  expect(all.map((white) => chanceOf(scoreFor(white)).white)).toEqual(all);
});

test('names lose what turns the words around them and what is no letter, and keep every script', () => {
  expect(plainName('\u202eAlex\u0007 and\n me\u2069')).toBe('Alex and me');
  expect(plainName('محمد علي')).toBe('محمد علي');
  // The joiner inside is part of how it is written.
  expect(plainName('علی\u200cرضا')).toBe('علی\u200cرضا');
  expect(['', ' \u202e ', '\u200b'].map(plainName)).toEqual(['', '', '']);
});

test('days are Perth\'s, and named for two of them', () => {
  const now = new Date('2026-12-22T04:00:00Z');
  expect(dayText('2026-12-22T01:00:00Z', now)).toBe('Today');
  expect(dayText('2026-12-20T17:00:00Z', now)).toBe('Yesterday');
  expect(dayText('2026-12-16T10:00:00Z', now)).toBe('16 December');
  expect(dayText('2025-05-03T10:00:00Z', now)).toBe('3 May 2025');
  // An old game that says no more of its day gets none.
  expect(['1858', '1858-03'].map((at) => [dayText(at, now), onDay(at, now)])).toEqual([['1858', 'in 1858'], ['March 1858', 'in March 1858']]);
});

test('moves by their number', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  expect(plyName(start, 13, 'Nd5#')).toBe('7.Nd5#');
  expect(plyName(start, 12, 'Ke7')).toBe('6...Ke7');
  const blacks = '6k1/6pp/8/8/8/8/5PPP/3R2K1 b - - 0 34';
  expect([plyName(blacks, 1, 'Kf7'), plyName(blacks, 2, 'Rd7+'), plyName(blacks, 3, 'Ke6')]).toEqual(['34...Kf7', '35.Rd7+', '35...Ke6']);
});

test('the first sentences of a text are not cut at a move number', () => {
  expect(firstSentences('The Vienna Gambit plays 3.f4 early. It wins space. Learn it first.', 2)).toBe('The Vienna Gambit plays 3.f4 early. It wins space.');
  expect(firstSentences('One sentence.', 2)).toBe('One sentence.');
});

test('an evaluation in words, from 55, 70 and 85 percent on, as on the server', () => {
  expect([0, 54, -55, 230, -231, 471, 472, -9997, 10000].map(evaluationWords)).toEqual([
    'Level', 'Level', 'Black is a little better', 'White is a little better', 'Black is better', 'White is better', 'White is winning', 'Black mates in 3', 'Checkmate',
  ]);
});

test('an evaluation as a number is of the side that is ahead', () => {
  expect([42, -221, 13, -13, 0, 9997, -9998, -10000].map(chanceWords)).toEqual(['White 54%', 'Black 69%', 'White 51%', 'Black 51%', '50% each', 'Mate in 3', 'Mate in 2', 'Checkmate']);
});

test('a day in the middle of a sentence', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  expect(['2026-12-22T09:00:00Z', '2026-12-21T09:00:00Z', '2026-12-04T09:00:00Z', '2025-05-04T09:00:00Z'].map((day) => onDay(day, now))).toEqual([
    'today', 'yesterday', 'on 4 December', 'on 4 May 2025',
  ]);
});

test('the first letter changes, and names keep theirs', () => {
  expect(upperFirst('rapid 1500 on Lichess')).toBe('Rapid 1500 on Lichess');
  expect(lowerFirst('Left a piece to Stockfish')).toBe('left a piece to Stockfish');
  expect([upperFirst(''), lowerFirst('')]).toEqual(['', '']);
});

test('how a game went, in words', () => {
  expect(outcomeText('lost', 'example_friend')).toBe('Lost to example_friend');
  expect(outcomeText('drew', 'Alex')).toBe('Drew with Alex');
});

test('moves are read out as words', () => {
  expect(['Nf3', 'Nxf7+', 'exd5', 'Nbd2', 'R1e2', 'e8=Q#', 'O-O', 'O-O-O+', 'e4', '1-0'].map(sayMove)).toEqual([
    'knight f3', 'knight takes f7, check', 'pawn from e takes d5', 'knight from b to d2', 'rook from 1 to e2', 'pawn e8, becomes a queen, checkmate',
    'castles kingside', 'castles queenside, check', 'pawn e4', '1-0',
  ]);
});
