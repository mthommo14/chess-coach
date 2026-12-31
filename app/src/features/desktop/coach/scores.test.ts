import { gradeIn, scoresIn } from './scores';

const news = (text: string, side: 'white' | 'black', under?: string) => scoresIn(text, side, under).map((one) => [one.text, one.says, one.news]);

test('a chance to win says what it means, and whether that is good for the player', () => {
  expect(news('You have 62%, and you are a little better.', 'black')).toEqual([['62%', 'Black is a little better', 'good']]);
  expect(news('It is 14% for White.', 'white')).toEqual([['14%', 'Black is winning', 'bad']]);
  expect(news('Now it is 14% for White.', 'black')).toEqual([['14%', 'Black is winning', 'good']]);
  expect(news('They have 78% now', 'white')).toEqual([['78%', 'Black is better', 'bad']]);
  expect(news('you have about 52%', 'white')).toEqual([['52%', 'Level', null]]);
  expect(scoresIn('You have 62%.', 'white')).toMatchObject([{ from: 9, to: 12 }]);
});

test('whose a chance is can be said in many ways', () => {
  const whose = (text: string) => scoresIn(text, 'white').map(({ text: written, news: how }) => `${written} ${how}`);
  expect(whose('9.Bh6 takes your win chance from 62% to 7%.')).toEqual(['62% good', '7% bad']);
  expect(whose('That takes you from 72% to 24%.')).toEqual(['72% good', '24% bad']);
  expect(whose('You had 72% before it; now you have 24%, and they are clearly better.')).toEqual(['72% good', '24% bad']);
  expect(whose('Your win chance after 9. Bh6 is 24%, and theirs 76%.')).toEqual(['24% bad', '76% bad']);
  expect(whose('Stockfish gives Black a 71% chance to win')).toEqual(['71% bad']);
  expect(whose('White: 62%, Black: 38%')).toEqual(['62% good', '38% good']);
  expect(whose('You would still have 88% with 22.Qh5, or 12% for White without it.')).toEqual(['88% good', '12% bad']);
  expect(whose("White's chance stays at 81%. They'd have 19%.")).toEqual(['81% good', '19% good']);
  expect(whose('There your opponent has 90%')).toEqual(['90% bad']);
  expect(whose('It keeps your 20%: they stay clearly better.')).toEqual(['20% bad']);
  expect(whose('It cuts their 80% to 45%.')).toEqual(['80% bad', '45% good']);
  expect(whose('It dropped you from about level at 53% to 15%, and they win a knight.')).toEqual(['53% null', '15% bad']);
});

test('a chance that the player has fallen to is no good news, also where it is still a good one', () => {
  const how = (text: string, side: 'white' | 'black' = 'white') => scoresIn(text, side).map(({ text: written, news: one }) => `${written} ${one}`);
  expect(how('That takes you from 78% to 57%. 18.Ra2 loses a pawn.')).toEqual(['78% good', '57% null']);
  expect(how('9.Bh6 takes your win chance from 90% all the way down to about 62%.')).toEqual(['90% good', '62% null']);
  expect(how('You had 78% and were clearly better before it; now you have 57% and are a little better.')).toEqual(['78% good', '57% null']);
  expect(how('It takes their chance from 22% to 43%.')).toEqual(['22% good', '43% null']);
  expect(how('It went from +2.9 to +1.2.')).toEqual(['+2.9 good', '+1.2 null']);
  // What rises is good news, and so are two chances that are only compared.
  expect(how('That takes you from 57% to 78%.')).toEqual(['57% good', '78% good']);
  expect(how('You have 78% with 14.Nf3, and you have 57% after 14.Nd5.')).toEqual(['78% good', '57% good']);
  expect(how('That takes you from 57% to 78%.', 'black')).toEqual(['57% good', '78% good']);
});

test('in a table the head of the column can say whose the chances are', () => {
  expect(news('24%', 'white', 'Your win chance')).toEqual([['24%', 'Black is better', 'bad']]);
  expect(news('24%', 'black', 'Chance for White')).toEqual([['24%', 'Black is better', 'good']]);
  expect(news('24%', 'white', 'White')).toEqual([]);
});

test('a score in pawns of an older conversation says the chance that it is', () => {
  expect(news('You are up, +2.9.', 'white')).toEqual([['+2.9', 'White is better: 74% for White', 'good']]);
  expect(news('It is -5.0 now', 'white')).toEqual([['\u22125.0', 'Black is winning: 86% for Black', 'bad']]);
  expect(news('It is \u22125.0 now', 'black')).toEqual([['\u22125.0', 'Black is winning: 86% for Black', 'good']]);
  expect(news('about +0.2', 'white')).toEqual([['+0.2', 'Level: 52% for White', null]]);
});

test('other numbers stay words', () => {
  for (const words of [
    'It ended 1-0.5', 'version 19.0.1', 'between 2-3 pawns', 'it rose +2.5%', '7...Nf6 and 3.5 pawns', 'a rook for +1',
    'You won 62% of your games', 'You have 62% of the points', 'You have 62% accuracy', 'accuracy was 88% for White', 'You have 48% with White',
    'You solved puzzles, and you have 62%', 'Your win chance fell by 20%', 'Your win chance is 20% lower', 'You have a 20% chance of missing it', 'The win chance is 62%',
    'You blunder. In 62% it is a fork', 'They have 162%',
  ]) expect(scoresIn(words, 'white')).toEqual([]);
});

test('a cell that only says how good a move was has the colour of that', () => {
  expect(['Mistake', 'Best move', 'blunder', 'A mistake.', 'Miss', 'A great move'].map(gradeIn)).toEqual(['mistake', 'best', 'blunder', 'mistake', 'miss', 'great']);
  expect(['About level', 'Good for White', 'move', ''].map(gradeIn)).toEqual([null, null, null, null]);
});
