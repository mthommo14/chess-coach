// What a move by the player means on the board it is made on. Pure.
import { drillTurn } from '../drill';
import { tryMove } from './layers';
import { turnOf, type Tab } from './model';
import { playEnding, playFen, playMove } from './play';
import { actOnPuzzle, drillOf, drillTry, sessionOf } from './subjects';

/** Whether the piece the player picks up can go anywhere. */
export function canMove(tab: Tab): boolean {
  if (tab.show) return false;
  if (tab.trial) return true;
  const { subject, line } = tab;
  const atEnd = line.cursor === line.moves.length;
  switch (subject.kind) {
    case 'play':
      // Looking back at an earlier move, a move is a trial.
      return !atEnd || (turnOf(playFen(tab)) === tab.side && playEnding(tab) === null);
    case 'game':
      return subject.ready;
    case 'puzzles': {
      const puzzle = subject.session?.puzzle;
      if (!puzzle) return false;
      return puzzle.phase === 'solving' ? atEnd : puzzle.phase === 'solved' || puzzle.phase === 'failed' || puzzle.phase === 'skipped';
    }
    case 'lesson':
      return subject.branch !== null && (!subject.drill || (atEnd && drillTurn(subject.drill) !== 'opponent'));
  }
}

/** Plays the player's move: in the game, as an answer, or as a trial that counts for nothing. */
export function move(tab: Tab, uci: string, now: number): Tab {
  if (!canMove(tab)) return tab;
  if (tab.trial) return tryMove(tab, uci);
  const { subject, line } = tab;
  const atEnd = line.cursor === line.moves.length;
  if (subject.kind === 'play' && atEnd) return playMove(tab, uci);
  if (subject.kind === 'puzzles' && sessionOf(tab)?.puzzle?.phase === 'solving') return actOnPuzzle(tab, { type: 'move', uci, now });
  if (subject.kind === 'lesson') {
    const drill = drillOf(tab);
    if (drill && drillTurn(drill) === 'you') return drillTry(tab, uci);
    // The lesson's own move is the next step of it.
    if (!drill && line.moves[line.cursor]?.uci === uci) return { ...tab, line: { ...line, cursor: line.cursor + 1 }, note: null };
  }
  return tryMove(tab, uci);
}
