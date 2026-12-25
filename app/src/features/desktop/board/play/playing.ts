// What goes on in a game by itself, besides Stockfish's answers: the word before it that a piece is about to be lost, the
// clock, the board that turns between two people, and the server that is told of a game when it is over or left.
import { useEffect, useSyncExternalStore } from 'react';

import { api } from '@/api/client';

import { useAppearance } from '../../appearance';
import { usePlayer } from '../../drive/data';
import { engine } from '../../engine/engine';
import { invalidate } from '../../resource';
import { other, turnOf, type Board } from '../../store/model';
import { clockOff, clockOn, gameId, isTimed, isToTurn, playEnding, playFen, toCheck, warn } from '../../store/play';
import { useThread, workspace } from '../../store/workspace';
import { leftOf } from './clock';
import { playedGame } from './kept';
import { confirmed, riskOf } from './risk';
import { warns } from './warning';

const { change } = workspace;

export function usePlaying(board: Board) {
  const seen = useSeen();
  useClock(board, seen);
  useTurning(board);
  useKeeping(board, seen);
}

function watchPage(listener: () => void) {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

/** Whether somebody can see the page. */
const useSeen = () => useSyncExternalStore(watchPage, () => document.visibilityState === 'visible', () => true);

// ---------- before Stockfish answers ----------

/** The player's last move and the position before it, "fen|uci", where it has to be looked at, with "|soon" after another warning. Null where nobody wants that. */
export function useWarned(board: Board): string | null {
  const level = usePlayer().data?.level.name ?? null;
  const wanted = warns(useAppearance(), level, useThread());
  const move = wanted ? toCheck(board) : null;
  return move && [move.fen, move.uci, ...(move.soon ? ['soon'] : [])].join('|');
}

/** Says which piece the move loses, and otherwise lets Stockfish answer. What comes back stops either. */
export function firstWarn(move: string | null, fen: string, id: string, answer: () => () => void): () => void {
  const [before, uci, soon] = move?.split('|') ?? [];
  const risk = before && uci ? riskOf(before, uci) : null;
  if (!risk || (soon && risk.piece !== 'q')) return answer();
  // Counting what can be taken does not see everything, so Stockfish at its best has to agree before anything is said.
  let stop = engine.play({ fen, last: null, step: null }, (best) => {
    const sure = confirmed(risk, fen, best);
    if (sure) change((now) => warn(now, fen, sure), id);
    else stop = answer();
  });
  return () => stop();
}

// ---------- the clock ----------

function useClock(board: Board, seen: boolean) {
  const { id } = board;
  const runs = seen && isTimed(board);
  const clock = board.subject.kind === 'play' && runs ? board.subject.clock : null;
  // It can stand as well when an earlier game takes the place of one whose clock was running.
  const stands = clock?.since === null;
  useEffect(() => {
    if (stands) change((now) => clockOn(now, Date.now()), id);
  }, [stands, id]);
  useEffect(() => {
    if (!runs) return undefined;
    return () => void change((now) => clockOff(now, Date.now()), id);
  }, [runs, id]);

  // The end is there on time, also while nobody moves.
  const turn = turnOf(playFen(board));
  useEffect(() => {
    if (!clock || clock.since === null) return undefined;
    // Looked at often and not waited for: after the computer has slept, a long timer comes late.
    const timer = setInterval(() => {
      if (leftOf(clock, turn, turn, Date.now()) === 0) change((now) => clockOff(now, Date.now()), id);
    }, 250);
    return () => clearInterval(timer);
  }, [clock, turn, id]);
}

// ---------- two people ----------

/** The move is seen from the side that made it before the board turns. */
const TURN_MS = 700;

function useTurning(board: Board) {
  const { id } = board;
  const turns = isToTurn(board);
  useEffect(() => {
    if (!turns) return undefined;
    const timer = setTimeout(() => change((now) => (isToTurn(now) ? { ...now, orientation: other(now.orientation) } : now), id), TURN_MS);
    return () => clearTimeout(timer);
  }, [turns, id]);
}

// ---------- the server ----------

/** What was sent last of each game, so that nothing is sent twice. */
const sent = new Map<string, string>();

/** The server gets the game on a board, as far as it was played. */
export function keep(board: Board | null) {
  const game = board && playedGame(board);
  if (!game) return;
  const [id, words] = [gameId(board), JSON.stringify(game)];
  if (sent.get(id) === words) return;
  sent.set(id, words);
  api.keepPracticeGame(id, game).then(
    () => invalidate('path'),
    // It is sent again with the next occasion, and nobody has to know: the game itself is in this browser.
    () => sent.delete(id),
  );
}

/** A game is kept when it is over, and when the player leaves it or the page. */
function useKeeping(board: Board, seen: boolean) {
  const { id } = board;
  const game = board.subject.kind === 'play' ? gameId(board) : null;
  const ended = game && playEnding(board);
  useEffect(() => {
    if (ended) keep(workspace.board(id));
  }, [ended, game, id]);
  useEffect(() => {
    if (!seen) return undefined;
    return () => keep(workspace.board(id));
  }, [seen, id]);
}
