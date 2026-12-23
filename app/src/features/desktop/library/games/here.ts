// Games against Stockfish that are over and that nobody has gone through yet. The server does not know them: they are
// on the boards of the threads, and the page of games has to show them all the same. Pure.
import type { GameOutcome, GameSummary } from '@/api/types';

import { canLookThrough, lookedAt } from '../../board/play/kept';
import { outcomeText, plural } from '../../format';
import type { Board, Thread } from '../../store/model';
import { isAgainst } from '../../store/play';
import type { ThreadColor } from '../../threads';
import type { Lead } from './words';

export interface GameHere {
  /** The board it was played on. */
  readonly board: Board;
  readonly thread: string;
  readonly color: ThreadColor;
  readonly outcome: GameOutcome;
  readonly opponent: string;
}

/** A game against Stockfish that was gone through, among the games that count for nothing. */
export const isStockfish = ({ opponent, players }: Pick<GameSummary, 'opponent' | 'players'>): boolean => players === null && /^Stockfish\b/.test(opponent);

/** Those of the thread that was used last come first. A game that was gone through has its review on the board after it. */
export const gamesHere = (threads: readonly Thread[]): readonly GameHere[] =>
  [...threads]
    .sort((one, two) => two.used - one.used)
    .flatMap(({ id, color, boards }) =>
      boards
        .filter((board, index) => isAgainst(board) && canLookThrough(board) && boards[index + 1]?.subject.kind !== 'game')
        .reverse()
        .map((board) => ({ board, thread: id, color, ...lookedAt(board) })),
    );

const SAID: Readonly<Record<GameOutcome, string>> = { won: 'You beat', lost: 'You lost to', drew: 'You drew with' };

/** "Stockfish, step 3" reads as a name in a list, and not in a sentence. */
export const inWords = (opponent: string): string => opponent.replace(', step', ' at step');
/** The first sentence for who has no games of their own yet. */
export const leadHere = ({ outcome, opponent }: Pick<GameHere, 'outcome' | 'opponent'>): Lead => ({ lead: `${SAID[outcome]} ${inWords(opponent)}.`, about: 'We have not gone through it yet.' });

const movesOf = ({ line }: Board) => plural(Math.ceil(line.moves.length / 2), 'move');
export const rowHere = ({ board, outcome, opponent }: GameHere) => ({ title: outcomeText(outcome, opponent), detail: `${movesOf(board)}. Not gone through yet` });

/** How it ended, for the board of the page. It is a picture: the game itself stays where it was played. */
export const endHere = ({ board, outcome, opponent }: GameHere, id: string): Board => ({
  ...board,
  id,
  name: 'How it ended',
  line: { ...board.line, cursor: board.line.moves.length },
  caption: { left: outcomeText(outcome, opponent), right: null, under: `After ${movesOf(board)}.` },
});
