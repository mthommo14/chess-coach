import { gradeIn, scoresIn } from './scores';

const news = (text: string, side: 'white' | 'black') => scoresIn(text, side).map((one) => (typeof one === 'string' ? one : [one.text, one.says, one.news]));

test('a number of Stockfish says what it means, and whether that is good for the player', () => {
  expect(news('You are up, +2.9.', 'white')).toEqual(['You are up, ', ['+2.9', 'White is better', 'good'], '.']);
  expect(news('It is -5.0 now', 'white')).toEqual(['It is ', ['\u22125.0', 'Black is better', 'bad'], ' now']);
  expect(news('It is \u22125.0 now', 'black')).toEqual(['It is ', ['\u22125.0', 'Black is better', 'good'], ' now']);
  expect(news('about +0.2', 'white')).toEqual(['about ', ['+0.2', 'Level', null]]);
});

test('other numbers stay words', () => {
  for (const words of ['It ended 1-0.5', 'version 19.0.1', 'between 2-3 pawns', 'it rose +2.5%', '7...Nf6 and 3.5 pawns', 'a rook for +1']) expect(scoresIn(words, 'white')).toEqual([words]);
});

test('a cell that only says how good a move was has the colour of that', () => {
  expect(['Mistake', 'Best move', 'blunder', 'A mistake.'].map(gradeIn)).toEqual(['mistake', 'best', 'blunder', 'mistake']);
  expect(['About level', 'Good for White', 'move', ''].map(gradeIn)).toEqual([null, null, null, null]);
});
