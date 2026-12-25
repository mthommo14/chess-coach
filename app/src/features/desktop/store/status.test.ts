import { lookingAt } from './status';

test('what the coach looks at first is named, in words that read on from the name of the board', () => {
  const said = [null, 'Starting position', '19.Qxd4', 'Before 7.Nf3', 'Trying 7.Nf3', 'Trying moves', 'Puzzle 3, White to move', 'Black to move', 'Shown by the coach', 'The Italian Game, 3.Bc4'].map(lookingAt);
  expect(said).toEqual([
    'Reading your question',
    'Reading your question',
    'Looking at 19.Qxd4',
    'Looking at the position before 7.Nf3',
    'Looking at what you tried',
    'Looking at what you tried',
    'Looking at puzzle 3',
    'Looking at the position',
    'Looking at the position',
    'Looking at the Italian Game, 3.Bc4',
  ]);
});
