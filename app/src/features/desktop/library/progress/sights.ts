// A mistake on the board beside the page: the position before it, with the player to move, so that they can do better.
import { api } from '@/api/client';
import type { GameReview, GameSummary, ProgressMistake } from '@/api/types';

import { openGame } from '../../drive/actions';
import { nameOf, openWhenHere } from '../../drive/sets';
import { readOnce } from '../../resource';
import { retryMove } from '../../store/layers';
import { shownFen } from '../../store/line';
import { colorName, type Board } from '../../store/model';
import { positionBoard } from '../../store/play';
import { gameBoard, gameLoaded } from '../../store/subjects';
import { newId } from '../../store/workspace';
import { showToast } from '../../toast';
import type { Sight } from '../sight';

/** A game names its mistakes by their titles, and not by their ids. */
type Kind = Pick<ProgressMistake, 'title'>;

/** The move of a game that was this kind of mistake. Null when it is none of its moments. */
export const plyOf = ({ moments }: Pick<GameReview, 'moments'>, { title }: Kind): number | null => moments.find((one) => one.pattern === title && one.by === 'you')?.ply ?? null;

/** `ply` is the mistake, and the board stands before it. */
export function mistakeBoard(id: string, review: GameReview, ply: number): Board {
  const board = retryMove(gameLoaded(gameBoard(id, review), review, ply), ply);
  return {
    ...board,
    name: 'Where it happened',
    from: 'progress',
    caption: { left: `${colorName(board.side)} to play`, right: `Against ${review.opponent}, move ${shownFen(board).split(' ')[5]}`, under: 'What would you play here instead?' },
  };
}

const read = (id: string) => readOnce(`game:${id}`, () => api.game(id));

/** Where it last happened. Until the game is here it is the picture of it, with the mistake played. */
export const newestSight = ({ pattern, newest, board }: ProgressMistake): Sight | null =>
  newest && {
    id: pattern,
    of: `${newest.game_id} ${newest.ply}`,
    boards: async () => [mistakeBoard(newId(), await read(newest.game_id), newest.ply)],
    ...(board && { meanwhile: () => positionBoard(newId(), board.fen, { orientation: board.orientation, side: board.orientation, name: 'Where it happened', from: 'progress' }) }),
  };

/** Where it happened in one game, or where that game turned when it is none of its moments. */
export const gameSight = ({ id }: Pick<GameSummary, 'id'>, kind: Kind): Sight => ({
  id,
  boards: async () => {
    const review = await read(id);
    const ply = plyOf(review, kind);
    return [ply === null ? gameLoaded(gameBoard(newId(), review), review, review.report?.turning_ply ?? undefined) : mistakeBoard(newId(), review, ply)];
  },
});

/** Opens the game at that move. */
export function openThere(game: GameSummary, kind: Kind) {
  // Where it cannot be read, the board says what went wrong with it.
  void openWhenHere(
    () => read(game.id).catch(() => null),
    () => nameOf(game),
    (review) => openGame(game, (review && plyOf(review, kind)) ?? undefined),
  );
}

/** A game where it turned, or at the move that is named. */
export const turnSight = (row: string, id: string, ply?: number): Sight => ({
  id: row,
  of: `${id} ${ply ?? ''}`,
  boards: async () => {
    const review = await read(id);
    const turned = ply ?? review.report?.turning_ply;
    return [{ ...gameLoaded(gameBoard(newId(), review), review, turned ?? Number.MAX_SAFE_INTEGER), name: turned === undefined || turned === null ? 'How it ended' : 'Where it turned' }];
  },
});

/** Opens a game of which only the address is known. */
export function openById(id: string, ply?: number) {
  openWhenHere(() => read(id), nameOf, (review) => openGame(review, ply)).catch(() => showToast('The game could not be opened. Try it again.'));
}
