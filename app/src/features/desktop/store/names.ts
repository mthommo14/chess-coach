// What threads and boards are called, what they are about, and which of them waits for the player. Pure.
import type { ChatSummary, Color, GameOutcome } from '@/api/types';

import { drillTurn } from '../drill';
import { dayText, outcomeText, plainName, plural } from '../format';
import { isThreadColor, nextColor, type ThreadColor } from '../threads';
import { withoutFen } from './fen';
import { isAsked } from './layers';
import { nameAt, placeIn, shownFen, showName } from './line';
import { colorName, START_FEN, turnOf, type Board, type Thread, type Workspace } from './model';
import { canMove } from './moves';
import { AGAINST, hasBegun, isAgainst, isGame, isTwo, playFen, resultOf, winnerOf } from './play';
import { drillOf, isUnsolved, setOf } from './subjects';
import { boardOf } from './threads';
import { phaseOf } from './walk';

const LONGEST_TITLE = 40;

/** "Ponziani" for "Ponziani Opening": what the opening is called when it is spoken of. */
export const shortOpening = (name: string) => name.split(':')[0]!.replace(/(?<!'s) (?:Opening|Game|Defen[cs]e)$/, '');

/** Cut at a word, with three dots. */
export function cut(text: string, most = LONGEST_TITLE): string {
  const line = text.trim().replace(/\s+/g, ' ');
  if (line.length <= most) return line;
  const end = line.lastIndexOf(' ', most - 3);
  return `${line.slice(0, end > 0 ? end : most - 3)}...`;
}

/** A board that the coach laid, by its words over it. "After 24...Kb8: 25.Rb1 goes after your pawn" was "After 24...Kb8: 25...." on its tab. */
export const laidName = (caption: string): string => cut(/^([^:]*\d\.[^:]*):\s/.exec(caption)?.[1] ?? caption);

const OUTCOMES: Record<GameOutcome, string> = { won: 'A win', lost: 'A loss', drew: 'A draw' };

/** What a board is called by itself. Null when it is nothing in particular. */
function nameOf(board: Board): string | null {
  // A game that goes on from a puzzle is still about the set.
  const subject = setOf(board) ?? board.subject;
  switch (subject.kind) {
    case 'play':
      if (subject.label !== null && subject.label !== AGAINST) return subject.label;
      // At which step it plays stands beside its name on the scoresheet. In a title it told nobody anything and did not fit on the tab.
      return isAgainst(board) && (subject.label !== null || board.line.moves.length > 0) ? AGAINST : null;
    case 'game':
      if (subject.players !== null) return subject.players;
      return subject.opponent === null ? (subject.ready ? OUTCOMES[subject.outcome] : 'A game') : outcomeText(subject.outcome, subject.opponent);
    case 'puzzles':
      return subject.title ?? 'Puzzles';
    case 'lesson':
      return subject.name ? shortOpening(subject.name) : 'Lesson';
    case 'ai':
      return aiName(subject.title);
    case 'walk':
    case 'note':
      return subject.title;
  }
}

/**
 * A game with an AI that the player has a side in is called by the other side, like one on a board of their own: "You against
 * Stockfish, step 8" is "Against Stockfish".
 */
function aiName(title: string): string {
  const other = (/^You against (.+)$/.exec(title) ?? /^(.+) against you$/i.exec(title))?.[1];
  return other === undefined ? title : `Against ${other.replace(/, step \d+$/, '')}`;
}

/** What stands at the head of its scoresheet: what the list or the parts on it are of. A game has its two sides there, and needs no name. */
export const sheetName = (board: Board): string => (['puzzles', 'walk', 'lesson'].includes(board.subject.kind) && plainName(nameOf(board) ?? '')) || 'Scoresheet';

/** What its tab says: a puzzle goes by its number, because the thread has the name of the set. */
function tabOf(board: Board): string | null {
  const subject = setOf(board) ?? board.subject;
  if (subject.kind !== 'puzzles' || subject.count === 1) return nameOf(board);
  const { session, resume } = subject;
  const index = session ? (session.puzzle ? session.index : null) : (resume?.index ?? null);
  return index === null || (subject.count > 0 && index >= subject.count) ? nameOf(board) : `Puzzle ${index + 1}`;
}

/** Two AIs are playing on it at this moment. */
const isLive = ({ subject }: Board): boolean => subject.kind === 'ai' && subject.status === 'playing' && subject.mine === null;

/** The moves that a name speaks of, each with its place in a game: "Stockfish's 12.Qe2" has Qe2 at "12.". */
const movesIn = (name: string) =>
  [...name.matchAll(/(\d+\.(?:\.\.)?) ?(O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)/g)].map(([, at, san]) => ({ at: at!, san: san! }));

/** The moves that a board shows: those of its own line, as far as what the coach shows on it has them too, and then that. */
function wayOf({ line, show }: Board): Parameters<typeof nameAt>[0] {
  if (!show) return line;
  const from = placeIn(line, show.start);
  return from === -1 ? { start: show.start, moves: show.steps } : { start: line.start, moves: [...line.moves.slice(0, from), ...show.steps] };
}

/** Each of them with its number, in order. */
const namesOn = (way: ReturnType<typeof wayOf>): readonly string[] => way.moves.map((_, index) => nameAt(way, index + 1)!);

/**
 * The name that a board was given. One that speaks of a move is only true while the board shows that move: where it has
 * another one in that place, or another position altogether, it is called by what it shows. Where a name speaks of two, as
 * "12.Qe2 in place of 12.Be2" does, it is about the one that the board was laid for.
 */
function givenName(board: Board): string | null {
  const { name, show, line } = board;
  const spoken = movesIn(name ?? '');
  if (spoken.length === 0) return name;
  const way = namesOn(wayOf(board));
  const laid = namesOn(line).flatMap(movesIn);
  const isOther = ({ at, san }: (typeof spoken)[number]) => {
    const there = spoken.filter((one) => one.at === at);
    const own = there.filter((one) => laid.some((move) => move.at === at && move.san === one.san));
    return there.length > 0 && !(own.length > 0 ? own : there).some((one) => one.san === san);
  };
  if (!way.flatMap(movesIn).some(isOther) && !(show && placeIn(line, show.start) === -1)) return name;
  return show ? laidName(show.title) || showName(show, 1) || name : way[0]!;
}

/** The first move that this board shows and one of the same name does not. */
function apartFrom(board: Board, others: readonly Board[]): string | null {
  const mine = namesOn(wayOf(board));
  const at = Math.max(...others.map((one) => namesOn(wayOf(one))).map((theirs) => mine.findIndex((move, index) => move !== theirs[index])));
  return mine[at] ?? null;
}

/**
 * The name on each board's tab, in order. Where a second one would have the same name, the first move that it has and the
 * other has not is said too, if the name is that of a move. Any other is numbered.
 */
export function boardNames(boards: readonly Board[]): readonly string[] {
  const names = boards.map((board) => plainName(givenName(board) ?? (isLive(board) ? 'Live' : tabOf(board)) ?? '') || 'Board');
  return names.map((name, index) => {
    const same = boards.filter((_, at) => at < index && names[at] === name);
    if (same.length === 0) return name;
    if (movesIn(name).length === 0) return `${name} ${same.length + 1}`;
    const apart = apartFrom(boards[index]!, same);
    return apart === null ? `${name} (${same.length + 1})` : `${name}, ${apart}`;
  });
}

/** What a board is about. A game that goes on from a puzzle is still about the set. */
const kindOf = (board: Board) => (setOf(board) ?? board.subject).kind;

/** A lesson or a set of puzzles that is done leads to the next one in the same thread, which is then what it is about. */
const isFollowed = (kind: Board['subject']['kind']): boolean => kind === 'walk' || kind === 'puzzles';

/** The board a thread is named after: the first with something of its own on it, or the last that followed on from it. */
function mainOf(thread: Thread): Board {
  const first = thread.boards.find((board) => nameOf(board) !== null) ?? boardOf(thread);
  const kind = kindOf(first);
  return isFollowed(kind) ? thread.boards.findLast((board) => kindOf(board) === kind)! : first;
}

const PLAINLY = { game: 'The game', ai: 'The game', puzzles: 'The puzzle', lesson: 'The lesson', walk: 'The lesson', note: 'The note' } as const;

/**
 * The same in a thread. Its title is right beside them, so the board it is named after does not say it again. Beside a
 * second lesson "The lesson" would say nothing, and each has its own name. So has each of two sets of puzzles.
 */
export function tabNames(thread: Thread): readonly string[] {
  const { id, ...main } = mainOf(thread);
  const subject = setOf(main) ?? main.subject;
  const title = titleOf(thread);
  const followed = isFollowed(subject.kind) && thread.boards.filter((board) => kindOf(board) === subject.kind).length > 1;
  const plain = subject.kind !== 'play' ? (followed ? null : PLAINLY[subject.kind]) : subject.label !== null || isAgainst(mainOf(thread)) ? 'The game' : null;
  return boardNames(thread.boards).map((name, index) => (plain !== null && thread.boards[index]!.id === id && name === title ? plain : name));
}

/** The one of a board, where it stands by itself: under each of two boards, and at the head of the scoresheet. */
export const tabName = (thread: Thread, board: string): string | null => tabNames(thread)[thread.boards.findIndex(({ id }) => id === board)] ?? null;

export const NEW_THREAD = 'New thread';

/** A question as a title. A position written out in it is on the board, and says nothing here. */
const titleOfWords = (asked: string): string => cut(withoutFen(asked)) || 'A position';

export function titleOf(thread: Thread): string {
  const main = mainOf(thread);
  return plainName(thread.name ?? nameOf(main) ?? (thread.asked ? titleOfWords(thread.asked) : '')) || (hasBegun(main) ? 'A position' : NEW_THREAD);
}

const RESULT = { won: 'You won', lost: 'You lost', drew: 'Draw' } as const;

/** What a thread is about, in the words of its second line. */
export function aboutOf(thread: Thread, now: Date = new Date()): string {
  const main = mainOf(thread);
  const { line } = main;
  const subject = setOf(main) ?? main.subject;
  switch (subject.kind) {
    case 'game':
      if (subject.toSee?.length) {
        const all = subject.moments?.length ?? 0;
        const seen = all - subject.toSee.length;
        return seen > 0 ? `${seen} of ${plural(all, 'moment')} seen` : `${plural(subject.toSee.length, 'moment')} to look at`;
      }
      return subject.endedAt ? `Game, ${dayText(subject.endedAt, now)}` : 'Game';
    case 'puzzles':
      // A practice without an end has no count.
      if (subject.count === 0) return subject.done > 0 ? `Puzzles, ${subject.done} done` : 'Puzzles';
      return subject.count > 1 ? `Puzzles, ${subject.done} of ${subject.count} done` : 'Puzzle';
    case 'lesson':
      return subject.done > 0 ? `Lesson, ${subject.done} of ${subject.count} done` : 'Lesson';
    case 'walk': {
      const parts = subject.walk?.parts ?? [];
      const done = parts.filter((part) => part.done).length;
      return done > 0 ? `${done} of ${plural(parts.length, 'part')} done` : 'Lesson';
    }
    case 'ai':
      return 'AI game';
    case 'note':
      return 'Encyclopedia';
    case 'play': {
      const result = resultOf(main);
      if (result) return RESULT[result];
      const winner = isTwo(main) ? winnerOf(main) : null;
      if (winner) return winner === 'nobody' ? RESULT.drew : `${colorName(winner)} won`;
      if (isGame(main)) return `Move ${playFen(main).split(' ')[5]}`;
      if (thread.asked !== null) return 'Question';
      if (line.moves.length > 0) return plural(Math.ceil(line.moves.length / 2), 'move');
      return hasBegun(main) ? 'Board' : 'Ask, or move a piece';
    }
  }
}

export type ThreadState = 'Not sent' | 'Thinking' | 'New answer' | 'Your move' | 'Paused' | 'Live';

export function isMyMove(board: Board): boolean {
  if (board.trial) return isAsked(board.trial);
  const { subject, line } = board;
  switch (subject.kind) {
    case 'play':
      return isAgainst(board) && isGame(board) && turnOf(playFen(board)) === board.side;
    case 'puzzles':
      // On an earlier position, or while an answer is played, a move would go nowhere.
      return isUnsolved(board) && canMove(board);
    case 'lesson': {
      const drill = drillOf(board);
      return drill !== null && drillTurn(drill) === 'you';
    }
    case 'walk':
      return phaseOf(board) === 'asking';
    case 'ai':
      return subject.status === 'your_move';
    case 'note':
      return subject.answer !== null && line.moves.length === 0;
    case 'game':
      return board.retry !== null;
  }
}

function isPaused(board: Board): boolean {
  if (board.subject.kind === 'ai') return board.subject.status === 'paused';
  const phase = phaseOf(board);
  return phase === 'paused' || phase === 'waiting' || phase === 'answered';
}

/** The coach is at it, also when that is only known from before the page was loaded. */
const isThinking = ({ chat, cut, words }: Pick<Thread, 'chat' | 'cut' | 'words'>): boolean =>
  chat.turn.status !== 'idle' || (cut !== null && (words === 'kept' || words === 'reading') && chat.error === null);

/** What waits on one board. */
export function stateOn(board: Board): ThreadState | null {
  // Puzzles always wait for a move, and how many are done says as much.
  if (board.subject.kind !== 'puzzles' && isMyMove(board)) return 'Your move';
  if (isPaused(board)) return 'Paused';
  return board.subject.kind === 'ai' && board.subject.status === 'playing' ? 'Live' : null;
}

/** The word at the right of a thread, the first that is true, or null. */
export function stateOf(thread: Thread): ThreadState | null {
  if (thread.chat.error?.retryOf) return 'Not sent';
  if (isThinking(thread)) return 'Thinking';
  if (thread.unread) return 'New answer';
  return stateOn(boardOf(thread)) ?? (thread.boards.some((board) => stateOn(board) === 'Live') ? 'Live' : null);
}

// ---------- the list ----------

interface ThreadRow {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly state: ThreadState | null;
  readonly color: ThreadColor;
  /** The position on its board, for the small picture. */
  readonly mini: { readonly fen: string; readonly orientation: Color };
  readonly used: number;
  /** Its place along the edge: `used`, or where a hand has hung it. */
  readonly hangs: number;
  /** It is the one on show. */
  readonly open: boolean;
  /** A conversation that this browser has not opened yet: its id is the one of the server. */
  readonly away: boolean;
}

const ABOUT_AWAY = { game: 'Game', ai_game: 'AI game', puzzles: 'Puzzles', lesson: 'Lesson', walk: 'Lesson' } as const;

export function titleAway({ name, about, message }: ChatSummary): string {
  const title = about?.kind === 'ai_game' && about.title ? aiName(about.title) : about?.title;
  return plainName(name ?? title ?? (message.trim() ? titleOfWords(message) : '')) || 'Question';
}

/** The colour a conversation was given, or one that suits when it never had any. */
export const colorAway = (chat: ChatSummary, threads: readonly Pick<Thread, 'color' | 'used'>[]): ThreadColor => (isThreadColor(chat.color) ? chat.color : nextColor(threads));

/** Every thread of the player, the one used last first, with those only the server knows. */
export function rowsOf(space: Workspace, now: Date = new Date()): readonly ThreadRow[] {
  const mine = space.threads.map((thread): ThreadRow => {
    const board = boardOf(thread);
    return {
      id: thread.id,
      title: titleOf(thread),
      about: aboutOf(thread, now),
      state: stateOf(thread),
      color: thread.color,
      mini: { fen: shownFen(board), orientation: board.orientation },
      used: thread.used,
      hangs: thread.hangs ?? thread.used,
      open: thread.id === space.active && space.library === null,
      away: false,
    };
  });
  const here = new Set([...space.threads, ...space.closed].map((thread) => thread.chat.sessionId));
  const away = space.known
    .filter((chat) => !here.has(chat.session_id))
    .map((chat): ThreadRow => ({
      id: chat.session_id,
      title: titleAway(chat),
      about: chat.about ? ABOUT_AWAY[chat.about.kind] : 'Question',
      state: chat.status === 'running' ? 'Thinking' : null,
      color: colorAway(chat, space.threads),
      mini: { fen: chat.board?.fen ?? START_FEN, orientation: chat.board?.orientation ?? 'white' },
      used: Date.parse(chat.used_at),
      hangs: Date.parse(chat.used_at),
      open: false,
      away: true,
    }));
  return [...mine, ...away].sort((a, b) => b.used - a.used);
}
