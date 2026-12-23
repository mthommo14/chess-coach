// A game that was pasted is kept and looked at. It counts as the player's own only when it is known to be.
import { api, ApiError } from '@/api/client';
import type { Color, ReadGame } from '@/api/types';

import { askAbout, focusBoard } from '../board/play/open';
import { followJob, startJob } from '../jobs';
import { firstAnswers, isAnswered, outcomeOf, playersOf, sideOf, type Answered } from '../library/games/add';
import { provide } from '../resource';
import { colorName, other, type Board } from '../store/model';
import { gameLoaded, playedBoard } from '../store/subjects';
import { workspace } from '../store/workspace';
import { showToast } from '../toast';
import { openGame, openPlayed } from './actions';

/** On the board it was pasted on, where the player is in it, or else in a thread of its own. */
function show(read: ReadGame, id: string, side: Color, result: ReadGame['result'], yours: boolean, onto: string | null) {
  const game = {
    id,
    time_class: 'rapid' as const,
    outcome: outcomeOf(result ?? '1/2-1/2', side),
    color: side,
    opponent: read[other(side)] ?? colorName(other(side)),
    players: yours ? null : playersOf(read),
  };
  if (onto === null) return openPlayed(game, read.start_fen, read.moves);
  workspace.change(({ id: board, name, line }) => {
    const next = playedBoard(board, game, read.start_fen, read.moves);
    return { ...next, name, line: { ...next.line, cursor: Math.min(line.cursor, next.line.moves.length) } };
  }, onto);
  focusBoard();
}

export async function keepRead(read: ReadGame, answers: Answered, onto: string | null) {
  const side = sideOf(answers);
  const yours = answers.who !== 'neither';
  const { id, job } = await api.keepGame({ pgn: read.pgn, side, yours, result: answers.result });
  followJob(job, playersOf(read));
  show(read, id, side, answers.result, yours, onto);
}

/** One of the player's own games: its review when it is here, and else the game while it is fetched and looked at. */
export async function openOwn(read: ReadGame, id: string, onto: string | null) {
  try {
    const review = await api.game(id);
    provide(`game:${id}`, review);
    if (onto === null) openGame(review);
    else workspace.change((board) => gameLoaded(playedBoard(board.id, review, read.start_fen, read.moves), review), onto);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'not_found') throw error;
    await startJob({ kind: 'game', game: id }, playersOf(read));
    show(read, id, read.yours ?? 'white', read.result, true, onto);
  }
}

/** The game that was pasted on this board. Only what it does not say itself is asked. */
export async function keepPasted({ id: board, subject }: Board) {
  if (subject.kind !== 'play' || subject.pasted === null) return;
  const read = await api.readGame(subject.pasted);
  if (read.id !== null) return openOwn(read, read.id, board);
  const answers = { ...firstAnswers(read), who: read.yours ?? ('neither' as const) };
  if (!isAnswered(answers)) return askAbout(read, board);
  await keepRead(read, answers, board);
  if (read.yours === null) showToast('Kept as a game of others.', { action: { label: 'I played in it', run: () => askAbout(read, board) } });
}
