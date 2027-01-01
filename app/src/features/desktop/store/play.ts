// A board of the player's own, alone, against Stockfish or for two people: whose move it is, Stockfish's answer, the
// clock, a warning before that answer, taking back, giving up and what the coach plays on it. Pure. A move made by a
// machine names the position it was thought out for, so one that comes late is dropped.
import type { BoardEvent, Color, PlayStart } from '@/api/types';
import type { PlayedMove } from '@/features/puzzle/puzzleMachine';
import { samePlace } from '@/features/puzzle/session';

import { freshClock, outOfTime, pressClock, startClock, stopClock } from '../board/play/clock';
import type { Risk } from '../board/play/risk';
import { endFen, endingOf, extend, shownFen, type Ending } from './line';
import { freeBoard, other, PLAY, START_FEN, turnOf, type Board, type Clock, type PlaySubject } from './model';

const playOf = (board: Board): PlaySubject | null => (board.subject.kind === 'play' ? board.subject : null);

const change = (board: Board, set: Partial<PlaySubject>, rest: Partial<Board> = {}): Board => ({ ...board, ...rest, subject: { ...playOf(board)!, ...set } });

/** The position the game has reached, whatever the player is looking back at. */
export const playFen = (board: Board): string => endFen(board.line);

/** What a game against Stockfish is called when nothing else says where it came from. */
export const AGAINST = 'Against Stockfish';
/** What a game of two people is called. */
const TWO = 'A game for two';

/** ", step 4", once it is known at which step Stockfish plays. */
export const opponentStep = ({ opponent }: Board): string => (typeof opponent === 'number' ? `, step ${opponent}` : '');

export const isPlaying = (board: Board): boolean => playOf(board) !== null;

/** Stockfish has the other side. */
export const isAgainst = (board: Board): boolean => isPlaying(board) && board.opponent !== null;

/** Two people have a side each. */
export const isTwo = (board: Board): boolean => Boolean(playOf(board)?.people);

/** What the server knows the game on this board as. */
export const gameId = (board: Board): string => playOf(board)?.game ?? board.id;

/**
 * How many moves the game began with: the good move that ended the puzzle it goes on from. It can be looked back at like
 * any other, and what is counted, said or taken back in the game comes after it.
 */
export function leadOf(board: Board): number {
  const after = playOf(board)?.after;
  const puzzle = (after?.session ?? after?.resume)?.puzzle;
  return puzzle?.phase === 'good' && puzzle.other?.fen === board.line.start ? 1 : 0;
}

/** What was played since. */
const ownMoves = (board: Board): readonly PlayedMove[] => board.line.moves.slice(leadOf(board));

/** Whether the player has made a move in it. */
export const hasMoved = (board: Board): boolean => ownMoves(board).some(({ by }) => by === 'me');

const atEnd = (board: Board) => board.line.cursor === board.line.moves.length;

type PlayEnding = Ending | 'resigned' | 'time' | 'queen';

/** Whether the pawn that ended the game became a queen. Somebody who is new may take another piece, and was first all the same. */
export const madeQueen = ({ line }: Board): boolean => line.moves.at(-1)?.uci[4] === 'q';

/** Whether a side has more than its king, so that it can still win when the other's time is up. */
const canWin = (fen: string, side: Color): boolean => (side === 'white' ? /[QRBNP]/ : /[qrbnp]/).test(fen.split(' ')[0]!);

export function playEnding(board: Board): PlayEnding | null {
  const play = playOf(board);
  if (play?.resigned) return 'resigned';
  if (play?.goal === 'queen' && board.line.moves.at(-1)?.uci.length === 5) return 'queen';
  const ending = endingOf({ ...board.line, cursor: board.line.moves.length });
  if (ending) return ending;
  const late = play?.clock ? outOfTime(play.clock) : null;
  return late && (canWin(playFen(board), other(late)) ? 'time' : 'draw');
}

/** Who has won, for whoever plays on this board. Null while the game goes on. */
export function winnerOf(board: Board): Color | 'nobody' | null {
  const turn = turnOf(playFen(board));
  switch (playEnding(board)) {
    case null:
      return null;
    case 'checkmate':
    case 'queen':
      return other(turn);
    case 'time':
      return other(outOfTime(playOf(board)!.clock!)!);
    case 'resigned':
      return other(isTwo(board) ? turn : board.side);
    default:
      return 'nobody';
  }
}

/** How a game against Stockfish came out for the player, or null while it goes on. */
export function resultOf(board: Board): 'won' | 'lost' | 'drew' | null {
  const winner = isAgainst(board) ? winnerOf(board) : null;
  if (winner === null) return null;
  return winner === 'nobody' ? 'drew' : winner === board.side ? 'won' : 'lost';
}

/** Whether something has happened on the board, or it began from a position of its own. */
export const hasBegun = (board: Board): boolean => board.line.moves.length > 0 || board.line.start !== START_FEN;

/** A game against Stockfish or between two people, also one that is over: a board that was never touched is not one yet. */
export const isAnyGame = (board: Board): boolean => isTwo(board) || (isAgainst(board) && (board.line.moves.length > 0 || playOf(board)!.label !== null));

/** One that is going on. */
export const isGame = (board: Board): boolean => isAnyGame(board) && playEnding(board) === null;

/** Stockfish has to answer: it is the other side's turn, and nothing else is going on over the board. */
export function owesMove(board: Board): boolean {
  if (!isAgainst(board) || board.trial || board.show || playOf(board)!.warning) return false;
  return turnOf(playFen(board)) !== board.side && playEnding(board) === null;
}

/** `now` is when it was played, for the clock. What the coach plays takes nobody's time. */
function add(board: Board, uci: string, by: 'me' | 'coach' | 'engine', now: number | null): Board {
  const following = atEnd(board);
  const line = extend({ ...board.line, cursor: board.line.moves.length }, uci, by);
  if (!line) return board;
  const { clock } = playOf(board)!;
  return change(board, { clock: clock && now !== null ? pressClock(clock, turnOf(playFen(board)), now) : clock }, { line: following ? line : { ...line, cursor: board.line.cursor } });
}

/** Whether the player has a move to make at the end of the line. Alone they move both sides, and two people do so in turn. */
export const mayPlay = (board: Board): boolean =>
  isPlaying(board) && atEnd(board) && (board.opponent === null || turnOf(playFen(board)) === board.side) && playEnding(board) === null;

export const playMove = (board: Board, uci: string, now: number): Board => (mayPlay(board) ? add(board, uci, 'me', now) : board);

/** Stockfish's answer to `fen`, at the step it played it. Dropped when the game has moved on, or was taken back, in the meantime. */
export function engineMove(board: Board, fen: string, uci: string, step: number, now: number | null = null): Board {
  if (!owesMove(board) || playFen(board) !== fen) return board;
  const next = add(board, uci, 'engine', now);
  // From here on it is a game at this step, whatever is measured of the player later.
  return next === board ? board : { ...next, opponent: step };
}

/** Whether there is a move of the player's to take back. */
export const canTakeBack = (board: Board): boolean => isPlaying(board) && ownMoves(board).some((move) => move.by !== 'engine');

/** Back to before the player's last move, with Stockfish's answer to it. What the coach played in one go goes in one go. */
export function takeBack(board: Board): Board {
  if (!canTakeBack(board)) return board;
  const { moves } = board.line;
  let last = moves.findLastIndex((move) => move.by !== 'engine');
  if (moves[last]!.by === 'coach') while (last > 0 && moves[last - 1]!.by === 'coach') last -= 1;
  const kept = moves.slice(0, last);
  // A warning goes with the move that it was about.
  const { warned } = playOf(board)!;
  return change(board, { resigned: false, warning: null, warned: warned !== null && warned > last ? null : warned, takenTo: last }, { trial: null, show: null, clue: null, line: { ...board.line, moves: kept, cursor: kept.length } });
}

/** Nothing was played since the player took a move back. */
export const isTakenBack = (board: Board): boolean => playOf(board)?.takenTo === board.line.moves.length;

export const resign = (board: Board): Board => (isGame(board) ? change(board, { resigned: true, warning: null }, { trial: null, show: null, clue: null }) : board);

/** The same position again, with the same side or the other one. `game` is what the server will know the new game as. */
export function playAgain(board: Board, game: string, side: Color = board.side): Board {
  const play = playOf(board);
  if (!play) return board;
  const lead = leadOf(board);
  return change(
    board,
    // One that began with a move on the free board has a name from now on, or without its moves it would count as nothing.
    { label: play.label ?? (isAgainst(board) ? AGAINST : null), resigned: false, warning: null, warned: null, takenTo: null, game, clock: play.clock && freshClock(play.clock) },
    { side, orientation: side, trial: null, show: null, clue: null, revealed: false, line: { ...board.line, moves: board.line.moves.slice(0, lead), cursor: lead } },
  );
}

// ---------- a warning, before Stockfish answers ----------

/** From one warning to the next there are at least so many moves of both sides, unless it is the queen. */
const APART = 8;

/**
 * The player's last move with the position before it, unless it was warned about already. `soon` after another warning
 * only the queen is worth one more.
 */
export function toCheck(board: Board): { readonly fen: string; readonly uci: string; readonly soon: boolean } | null {
  const { moves, start } = board.line;
  const last = moves.at(-1);
  if (!owesMove(board) || last?.by !== 'me' || moves.length === leadOf(board)) return null;
  const { warned } = playOf(board)!;
  return warned === moves.length ? null : { fen: moves.at(-2)?.fen ?? start, uci: last.uci, soon: warned !== null && moves.length - warned < APART };
}

/** Stockfish waits, and an arrow shows what can take the piece. Dropped when the game has moved on in the meantime. */
export function warn(board: Board, fen: string, risk: Risk): Board {
  if (!owesMove(board) || playFen(board) !== fen) return board;
  const clue = { fen, arrows: [{ from: risk.by.square, to: risk.square, tone: 'bad' as const }], squares: [risk.square] };
  return change(board, { warning: risk, warned: board.line.moves.length }, { clue, line: { ...board.line, cursor: board.line.moves.length } });
}

/** The piece that Stockfish would move, and once that is there, where it goes. */
export function hinted(board: Board, fen: string, uci: string): Board {
  if (shownFen(board) !== fen) return board;
  const [from, to] = [uci.slice(0, 2), uci.slice(2, 4)];
  const again = board.clue?.fen === fen && board.clue.squares.includes(from);
  return { ...board, clue: { fen, arrows: again ? [{ from, to, tone: 'neutral' }] : [], squares: [from] } };
}

/** The player leaves the move as it is, and Stockfish answers. */
export const letStand = (board: Board): Board => (warningOf(board) ? change(board, { warning: null }, { clue: null }) : board);

export const warningOf = (board: Board): Risk | null => playOf(board)?.warning ?? null;

// ---------- the clock ----------

/** Whether time goes by: from the first move until the end, while nothing lies over the board and nothing is asked. */
export const isTimed = (board: Board): boolean =>
  Boolean(playOf(board)?.clock) && !warningOf(board) && !board.trial && !board.show && board.line.moves.length > 0 && playEnding(board) === null;

function withClock(board: Board, how: (clock: Clock) => Clock): Board {
  const clock = playOf(board)?.clock;
  const next = clock && how(clock);
  return !next || next === clock ? board : change(board, { clock: next });
}

export const clockOn = (board: Board, now: number): Board => (isTimed(board) ? withClock(board, (clock) => startClock(clock, now)) : board);
/** What the side to move has used is taken off, and when nothing is left the game is over. */
export const clockOff = (board: Board, now: number): Board => withClock(board, (clock) => stopClock(clock, turnOf(playFen(board)), now));

// ---------- set up by the coach, or by a button ----------

/** A game against Stockfish that somebody set up. The coach's own keeps the name it has on the server. */
export function gameFrom(board: string, start: Partial<Pick<PlayStart, 'id' | 'title' | 'goal' | 'color' | 'fen'>> & { readonly level?: number | null; readonly clock?: Clock | null }): Board {
  const fen = start.fen ?? START_FEN;
  const side = start.color ?? turnOf(fen);
  return freeBoard(board, {
    subject: { ...PLAY, label: start.title ?? AGAINST, goal: start.goal ?? null, game: start.id ?? null, clock: start.clock ?? null },
    line: { start: fen, moves: [], cursor: 0 },
    side,
    orientation: side,
    opponent: start.level ?? 'near',
  });
}

/** A game of two people at this board. It lies as White sees it, or as whoever is to move does where it turns. */
export const gameForTwo = (board: string, { fen = START_FEN, clock = null, turns }: { readonly fen?: string; readonly clock?: Clock | null; readonly turns: boolean }): Board =>
  freeBoard(board, { subject: { ...PLAY, label: TWO, people: { turns }, clock }, line: { start: fen, moves: [], cursor: 0 }, orientation: turns ? turnOf(fen) : 'white', opponent: null });

/** Whether the board has to be turned to whoever is to move. */
export const isToTurn = (board: Board): boolean =>
  Boolean(playOf(board)?.people?.turns) && atEnd(board) && !board.trial && !board.show && board.line.moves.length > 0 && board.orientation !== turnOf(playFen(board)) && playEnding(board) === null;

/** A position to look at and move about in, with nobody answering. */
export const positionBoard = (id: string, fen: string, set: Partial<Board> = {}): Board =>
  freeBoard(id, { opponent: null, line: { start: fen, moves: [], cursor: 0 }, orientation: turnOf(fen), side: turnOf(fen), ...set });

/**
 * What the coach does on the player's own board, because they asked for it: moves played on it, or a position set up.
 * Null when this board is not one to do that on: a game that was played, a puzzle or a lesson stays as it is.
 */
export function onOwnBoard(board: Board, event: BoardEvent): Board | null {
  if (!isPlaying(board) || event.kind === 'find_move') return null;
  if (event.kind === 'position') {
    return { ...board, subject: PLAY, opponent: null, trial: null, show: null, clue: null, line: { start: event.fen, moves: [], cursor: 0 }, orientation: event.orientation, side: event.orientation };
  }
  if (!samePlace(playFen(board), event.fen)) return null;
  const at = { ...board, trial: null, show: null, line: { ...board.line, cursor: board.line.moves.length } };
  return event.moves.reduce<Board>((before, move) => add(before, move.uci, 'coach', null), at);
}
