import { START_FEN } from '../../store/model';
import { asOpponent, fromBefore } from './instead';

const moves = [
  { by: 'you', san: 'e4', fen_before: START_FEN },
  { by: 'opponent', san: 'e5', fen_before: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1' },
] as unknown as Parameters<typeof fromBefore>[0]['moves'];

test('a game begins before a move of the player, with their side, and not before one of the opponent', () => {
  expect(fromBefore({ moves, color: 'white' }, 1)).toEqual({ fen: START_FEN, side: 'white', move: '1.e4' });
  for (const ply of [0, 2, 3]) expect(fromBefore({ moves, color: 'white' }, ply)).toBeNull();
});

test('the opponent of that game is the first choice, as strong as their rating says', () => {
  const choices = (opponent: string, step: number | null | undefined) => asOpponent({ opponent, opponent_level: step as number | null }, { confidence: 'good' });
  expect(choices('example_friend', 4)[0]).toMatchObject({ opponent: 4, label: 'Like example_friend' });
  expect(choices('Stockfish, step 3', 3)[0]).toMatchObject({ opponent: 3, label: 'As in that game' });
  // Every level is there as well, and nobody else at the board.
  expect(choices('example_friend', 5).map(({ opponent }) => opponent)).toEqual([5, 'near', 1, 3, 5, 7, 10]);
  expect(new Set(choices('example_friend', 5).map(({ id }) => id)).size).toBe(7);
  // Nothing says how strong somebody without a rating is, and a server from before this says nothing at all.
  for (const step of [null, undefined]) expect(choices('example_friend', step)[0]).toMatchObject({ opponent: 'near' });
});
