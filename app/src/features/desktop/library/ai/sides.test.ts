import type { Player } from './words';
import { sidesIn } from './sides';

const PLAYERS = [
  { id: 'claude-opus-5-6', name: 'Opus 5.6', kind: 'claude' },
  { id: 'claude-opus-5-5', name: 'Opus 5.5', kind: 'claude' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', kind: 'claude' },
  ...Array.from({ length: 10 }, (_, index) => ({ id: `stockfish-${index + 1}`, name: `Stockfish, step ${index + 1}`, kind: 'stockfish' })),
  { id: 'you', name: 'You', kind: 'you' },
] as readonly Player[];
const read = (typed: string) => {
  const sides = sidesIn(typed, PLAYERS);
  return sides && `${sides.white} ${sides.black}`;
};

test.each([
  ['Opus 5.6 against Stockfish 8', 'claude-opus-5-6 stockfish-8'],
  ['opus 5.5 vs opus 5.6', 'claude-opus-5-5 claude-opus-5-6'],
  ['Claude Opus 5-5 v haiku', 'claude-opus-5-5 claude-haiku-5-5'],
  ['stockfish at step 3 plays stockfish, step 10', 'stockfish-3 stockfish-10'],
  ['Stockfish against Opus', 'stockfish-10 claude-opus-5-6'],
  ['me against haiku', 'you claude-haiku-5-5'],
  ['You against Opus 5.6', 'you claude-opus-5-6'],
  ['Can you show me Opus against Haiku', 'claude-opus-5-6 claude-haiku-5-5'],
  ['I want Opus to play Stockfish 4', 'claude-opus-5-6 stockfish-4'],
  ['Opus with black against Haiku', 'claude-haiku-5-5 claude-opus-5-6'],
  ['Opus against Haiku with white', 'claude-haiku-5-5 claude-opus-5-6'],
  ['Opus against opus', 'claude-opus-5-6 claude-opus-5-6'],
])('%s', (typed, sides) => expect(read(typed)).toBe(sides));

test.each([
  'Why did Opus 5.6 beat Opus 5.5?',
  'Is Opus stronger than Stockfish?',
  'Opus 5.6',
  'Opus 9.9 against Stockfish 3',
  'Opus, Haiku and Stockfish',
  'Show me the last game',
  '',
])('"%s" is for the coach', (typed) => expect(read(typed)).toBeNull());

test('before the players are known nobody is named', () => expect(sidesIn('Opus against Haiku', [])).toBeNull());
