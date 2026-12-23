// What is said beside the board: who has the pieces, whose turn it is, and what the coach is asked about. Pure.
import type { Color } from '@/api/types';

import { drillTurn } from '../drill';
import { moveName, nameAt, showName, shownFen, shownLine } from './line';
import { colorName, other, START_FEN, turnOf, type Tab } from './model';
import { isPlaying, playEnding, playFen } from './play';
import { drillOf, isUnsolved, missOf, sessionOf } from './subjects';
import { shortOpening } from './tabs';

export type Controller = 'you' | 'shared' | 'coach';

/** Who can move the player's pieces: only the player, unless a demonstration is on or the coach was let in. */
export function controllerOf(tab: Tab): Controller {
  if (tab.show) return 'coach';
  return tab.shared && !tab.trial ? 'shared' : 'you';
}

export interface Turn {
  readonly text: string;
  /** The side to move, for the square beside the words. None during a demonstration. */
  readonly side: Color | null;
  /** The player's colour, named after "Your move". */
  readonly mine: Color | null;
}

/** Whether what the board is for has yet to arrive. */
const isLoading = ({ subject }: Tab): boolean =>
  (subject.kind === 'game' && !subject.ready) || (subject.kind === 'puzzles' && !subject.session) || (subject.kind === 'lesson' && subject.branch === null);

const ENDINGS = { checkmate: 'Checkmate', stalemate: 'Stalemate', draw: 'Draw' } as const;

export function turnText(tab: Tab): Turn {
  const fen = shownFen(tab);
  const side = turnOf(fen);
  const yours = (text = 'Your move'): Turn => ({ text, side, mine: side });
  const either: Turn = { text: `${colorName(side)} to move`, side, mine: null };
  const over = (text: string): Turn => ({ text, side: null, mine: null });

  if (tab.show) {
    const { steps, at } = tab.show;
    return steps.length > 0 ? over(`Showing ${Math.max(1, at)} of ${steps.length > tab.show.until && at <= tab.show.until ? tab.show.until : steps.length}`) : either;
  }
  if (tab.trial) return tab.trial.find && tab.trial.line.cursor === 0 ? yours() : either;
  if (isLoading(tab)) return over('Loading');
  if (isPlaying(tab)) {
    const ending = playEnding(tab);
    if (ending) return over(ending === 'checkmate' ? `Checkmate, ${turnOf(playFen(tab)) === tab.side ? 'Stockfish wins' : 'you win'}` : ENDINGS[ending]);
    if (turnOf(playFen(tab)) !== tab.side) return { text: 'Stockfish thinking', side: other(tab.side), mine: null };
    return tab.line.cursor === tab.line.moves.length ? yours() : either;
  }
  if (tab.retry !== null) return yours('Your move again');
  const puzzle = sessionOf(tab)?.puzzle;
  if (puzzle) {
    if (puzzle.phase === 'solving') return yours(missOf(tab) ? 'Your move again' : 'Your move');
    if (puzzle.phase === 'solved') return over('Solved');
    if (puzzle.phase === 'failed' || puzzle.phase === 'skipped') return over(puzzle.phase === 'failed' ? 'Solution' : 'Skipped');
    return either;
  }
  const drill = drillOf(tab);
  if (drill) {
    const turn = drillTurn(drill);
    if (turn === 'done') return over('Line finished');
    return turn === 'you' ? yours(drill.tries > 0 ? 'Your move again' : 'Your move') : either;
  }
  return tab.subject.kind === 'lesson' && side === tab.side ? yours() : either;
}

const WAY_BACK = { play: 'Back to play', game: 'Back to game', puzzles: 'Back to puzzle', lesson: 'Back to lesson' } as const;
export const wayBack = (tab: Tab): string => WAY_BACK[tab.subject.kind];

/** The position a message is about, in the words under the text box. */
export function contextOf(tab: Tab): string {
  if (tab.show) return showName(tab.show) ?? (tab.show.steps.length > 0 ? `Before ${showName(tab.show, 1)}` : 'Shown by the coach');
  const line = shownLine(tab);
  const last = nameAt(line, line.cursor);
  if (tab.trial) return last ? `Trial · ${last}` : 'Trial';
  const { subject } = tab;
  switch (subject.kind) {
    case 'game':
      if (tab.retry !== null) return `Before ${nameAt(tab.line, tab.retry)}`;
      return last ?? 'Starting position';
    case 'puzzles': {
      const session = subject.session;
      if (!session?.puzzle) return session?.set.title ?? 'Puzzles';
      return `Puzzle ${session.index + 1} · ${colorName(turnOf(shownFen(tab)))} to move`;
    }
    case 'lesson':
      return [subject.name ? shortOpening(subject.name) : 'Lesson', last].filter(Boolean).join(' · ');
    case 'play': {
      const place = last ?? (tab.line.start === START_FEN ? 'Starting position' : `${colorName(turnOf(tab.line.start))} to move`);
      return subject.label ? `${subject.label} · ${place}` : place;
    }
  }
}

/** Whether there is a move for the player to find: in a puzzle, in place of a mistake, or one the coach asked for. */
const isFinding = (tab: Tab): boolean => isUnsolved(tab) || (tab.trial ? tab.trial.find !== null && tab.trial.line.moves.length === 0 : tab.retry !== null);

/** Whether the best line, a mate's distance and the engine's arrows are kept from the player here. */
export const conceals = (tab: Tab): boolean => isFinding(tab) && !tab.revealed && !tab.show;

/** "Why is 19.Qxd4 bad?" */
export const whyAsked = (fen: string, san: string): string => `Why is ${moveName(fen, san)} bad?`;
