// Games against Stockfish that are over and that nobody has gone through yet. The server does not know them: they are
// on the boards of the threads, and the page of games has to show them all the same. Pure.
import type { GameOutcome, GameSummary } from '@/api/types';

import { canLookThrough, lookedAt } from '../../board/play/kept';
import { outcomeText, plural } from '../../format';
import type { Asked } from '../../games';
import type { Board, Thread } from '../../store/model';
import { isAgainst } from '../../store/play';

export interface GameHere {
  /** The board it was played on. */
  readonly board: Board;
  readonly thread: string;
  readonly outcome: GameOutcome;
  readonly opponent: string;
}

/** A game against Stockfish that was gone through, among the games that count for nothing. */
export const isStockfish = ({ opponent, players }: Pick<GameSummary, 'opponent' | 'players'>): boolean => players === null && /^Stockfish\b/.test(opponent);

/** Those of the thread that was used last come first. A game that was gone through is in the list of the server. */
export const gamesHere = (threads: readonly Thread[]): readonly GameHere[] =>
  [...threads]
    .sort((one, two) => two.used - one.used)
    .flatMap(({ id, boards }) =>
      boards
        .filter((board) => isAgainst(board) && canLookThrough(board) && board.subject.kind === 'play' && board.subject.looked === null)
        .reverse()
        .map((board) => ({ board, thread: id, ...lookedAt(board) })),
    );

/** Those that fit what the list is narrowed to. They have no speed, nobody has looked at them, and what opening it was is not known. */
export function narrowed(games: readonly GameHere[], { outcome, kind, seen, words }: Asked): readonly GameHere[] {
  if (seen || (kind !== 'all' && kind !== 'others')) return [];
  const asked = words.toLowerCase().split(/\s+/);
  return games.filter((game) => (outcome === null || game.outcome === outcome) && asked.every((word) => outcomeText(game.outcome, game.opponent).toLowerCase().includes(word)));
}

const SAID: Readonly<Record<GameOutcome, string>> = { won: 'You beat', lost: 'You lost to', drew: 'You drew with' };

/** "Stockfish, step 3" reads as a name in a list, and not in a sentence. */
const inWords = (opponent: string): string => opponent.replace(', step', ' at step');
/** What is so about one of them: "You lost to Stockfish at step 3". */
export const saidHere = ({ outcome, opponent }: Pick<GameHere, 'outcome' | 'opponent'>): string => `${SAID[outcome]} ${inWords(opponent)}`;

const movesOf = ({ line }: Board) => plural(Math.ceil(line.moves.length / 2), 'move');
/** Under the board that shows how it ended. The hosted copy never looks at one of these, so there it does not wait for that. */
export const aboutHere = ({ board }: Pick<GameHere, 'board'>, hosted: boolean): string =>
  `This is how it ended, after ${movesOf(board)}. ${hosted ? 'Practice games are not analysed on this site, but you can step through it.' : 'We have not gone through it yet.'}`;
export const rowHere = ({ board, outcome, opponent }: GameHere, hosted: boolean) => ({ title: outcomeText(outcome, opponent), detail: hosted ? movesOf(board) : `${movesOf(board)}. Not gone through yet` });

/** How it ended, for the board of the page. It is a picture: the game itself stays where it was played. */
export const endHere = ({ board, outcome, opponent }: GameHere, id: string): Board => ({
  ...board,
  id,
  name: 'How it ended',
  line: { ...board.line, cursor: board.line.moves.length },
  caption: { left: outcomeText(outcome, opponent), right: null, under: `After ${movesOf(board)}.` },
});
