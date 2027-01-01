// Everything the workspace keeps. A thread is a conversation with the coach and the boards it is about; the views draw
// this and nothing else holds board state. A board is a base line (a game, a puzzle, a lesson, a game against
// Stockfish) with at most one layer over it: a trial or a demonstration. Leaving a layer drops it, so what was under it
// is always exactly as it was.
import type {
  AiGameStatus,
  AppPlace,
  AttemptRequest,
  BoardArrow,
  BoardEvent,
  ChatSummary,
  Color,
  GameOutcome,
  Move,
  PlayerSite,
  PlayStart,
  TrainingSetRequest,
  TriedMove,
  Walk,
  WalkReply,
  WalkRequest,
  WatchReason,
} from '@/api/types';
import type { ChatState } from '@/features/chat/chatReducer';
import type { LastMove, PlayedMove, PuzzleState } from '@/features/puzzle/puzzleMachine';
import type { PuzzleSession } from '@/features/puzzle/session';

import type { Risk } from '../board/play/risk';
import type { Drill } from '../drill';
import type { ThreadColor } from '../threads';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ---------- what a board is about ----------

/** Moves from a position, and how many of them are on the board. */
export interface Line {
  readonly start: string;
  readonly moves: readonly PlayedMove[];
  readonly cursor: number;
}

/** The time of the side to move goes down from `since`, and stands while that is null. In milliseconds. */
export interface Clock {
  /** What each side began with, and what every move adds. */
  readonly base: number;
  readonly add: number;
  readonly white: number;
  readonly black: number;
  readonly since: number | null;
}

/** Any position to move on, alone, against Stockfish (`Board.opponent`) or by two people. `label` names where it came from. */
export interface PlaySubject {
  readonly kind: 'play';
  readonly label: string | null;
  /** What the position was chosen for, when the coach set it up. */
  readonly goal: PlayStart['goal'];
  /** The player has given up, or in a game of two people the side to move has. */
  readonly resigned: boolean;
  /** What the server knows the game as. The board's own id until there is a second game on it. */
  readonly game: string | null;
  /** Two people play at this board, and it turns to whoever is to move when they want it to. */
  readonly people: { readonly turns: boolean } | null;
  readonly clock: Clock | null;
  /** The piece that the player's last move leaves to be taken. Stockfish waits until they have said what they want. */
  readonly warning: Risk | null;
  /** How many moves there were at the last warning. */
  readonly warned: number | null;
  /** How many moves the last taking back left. No other move was made while there are still as many. */
  readonly takenTo: number | null;
  /** The text of the game that was pasted on this board, until it is kept. */
  readonly pasted: string | null;
  /** The set with the puzzle that this game goes on from. It waits under the game for its next puzzle. */
  readonly after: PuzzlesSubject | null;
  /** How many moves led to the game: the good move that ended the puzzle it goes on from, or none. Ask `leadOf` in play.ts. */
  readonly lead: number;
  /** The review that was made of this game, by its id. Null until somebody has gone through it. */
  readonly looked: string | null;
}

/** One of the player's games, or one that was pasted. */
export interface GameSubject {
  readonly kind: 'game';
  readonly id: string;
  readonly outcome: GameOutcome;
  /** Null until it is known, for a game opened by its id alone. */
  readonly opponent: string | null;
  readonly endedAt: string | null;
  /** "Morphy against Duke Karl", when it is a game of others. */
  readonly players: string | null;
  /** Its moves are on the board. */
  readonly ready: boolean;
  /** The moments that are known, by their ply. They come one after another while Stockfish looks at the game. */
  readonly moments: readonly number[] | null;
  /** Those that have not been on the board yet. Null while nothing is known. */
  readonly toSee: readonly number[] | null;
  /** The player's own moves whose better move was said, because they found it or asked. */
  readonly told?: readonly number[];
}

/** A puzzle on the board before there is a set with it (`waiting.ts`). */
export interface Waiting {
  /** The server's name for it. */
  readonly puzzle: string;
  /** The move that led to it. */
  readonly last: LastMove | null;
  /** The set that it begins. Null for the brilliant move of the day, which has one of its own. */
  readonly makes: TrainingSetRequest | null;
  /** The player's move, until the set is here to say what it is worth. */
  readonly tried: string | null;
  /** The set could not be made. Another move asks for it again. */
  readonly failed: boolean;
}

export interface PuzzlesSubject {
  readonly kind: 'puzzles';
  readonly id: string;
  readonly title: string | null;
  /** How many puzzles there are and how many are done, for the list of threads. */
  readonly count: number;
  readonly done: number;
  readonly session: PuzzleSession | null;
  /** Where the player was, for when the set has been fetched again. */
  readonly resume: { readonly index: number; readonly puzzle: Omit<PuzzleState, 'puzzle'> | null; readonly pending: AttemptRequest | null } | null;
  readonly waits: Waiting | null;
}

/** An opening lesson with lines to drill. */
export interface LessonSubject {
  readonly kind: 'lesson';
  readonly id: string;
  readonly name: string | null;
  /** How many of its lines there are and how many were drilled. */
  readonly count: number;
  readonly done: number;
  readonly branch: string | null;
  readonly drill: Drill | null;
}

/** A lesson on the board, one step at a time (`Walk` in docs/api.md). The server keeps the place. */
export interface WalkSubject {
  readonly kind: 'walk';
  /** Empty until the server has begun it. */
  readonly id: string;
  readonly title: string;
  /** The step on the board, with the parts of the lesson. Null until it is here. */
  readonly walk: Walk | null;
  /** Where in the board's line the moves of this step begin. */
  readonly from: number;
  /** The coach goes on by itself. False while the player has the pieces. */
  readonly going: boolean;
  /** The player's move that is being looked at. */
  readonly trying: string | null;
  /** What was said about the last try or clue at this step. */
  readonly reply: WalkReply | null;
}

/** A game between two AIs, or against one. */
export interface AiSubject {
  readonly kind: 'ai';
  readonly id: string;
  readonly title: string;
  readonly status: AiGameStatus | null;
  /** The side the player has in it. Null when they only watch. */
  readonly mine: Color | null;
}

/** A board of a note in the encyclopedia. */
export interface NoteSubject {
  readonly kind: 'note';
  readonly id: string;
  readonly title: string;
  /** Which of the note's boards. */
  readonly at: number;
  /** The move to find first, until it is found. */
  readonly answer: Move | null;
  /** What is asked, when it is not simply the best move. */
  readonly question: string | null;
  /** How often another move was tried. */
  readonly tries: number;
  /** What the note says of the position. It has none while there is a move to find. */
  readonly verdict: string | null;
  /** The note's words under its board. They can give the answer away. */
  readonly text: string;
  /** The moves after the answer, which come on the board with it. */
  readonly after: readonly Move[];
}

export type Subject = PlaySubject | GameSubject | PuzzlesSubject | LessonSubject | WalkSubject | AiSubject | NoteSubject;

// ---------- the layers over it ----------

/** Moves tried out over the board, which count for nothing and are gone when the player goes back. */
export interface Trial {
  readonly line: Line;
  /** The last move before the trial began, still marked until something is tried. */
  readonly before: PlayedMove | null;
  /** The move of a reviewed game that is being tried again. */
  readonly retryOf: number | null;
  /** What the review makes of the first move tried. */
  readonly judged: TriedMove | null;
  /** A move the coach asked for, which the first move answers. */
  readonly find: BoardEvent | null;
  /** How many moves led up to that question. The player's own come after them. */
  readonly lead: number;
}

export interface ShowStep {
  readonly uci: string;
  readonly san: string;
  readonly fen: string;
  /** What the move does, in "you" and "they" terms. */
  readonly says: string | null;
  /** The squares the moved piece now attacks, when that is the point of the move. */
  readonly attacks: readonly string[];
  /** White's evaluation, once it is known. */
  readonly cp: number | null;
}

/** A line played out on the board, one move at a time. */
export interface Show {
  readonly kind: 'why' | 'best' | 'line' | 'lesson';
  /** The move or the idea it is about. */
  readonly title: string;
  /** The question it answers, as the player asked it. */
  readonly ask: string | null;
  readonly start: string;
  readonly startCp: number | null;
  /** What is said before the first move. */
  readonly opening: string | null;
  readonly arrows: readonly BoardArrow[];
  readonly highlights: readonly string[];
  readonly steps: readonly ShowStep[];
  /** How many of the steps are on the board. */
  readonly at: number;
  readonly playing: boolean;
  /** It plays by itself up to here; the rest is there to step through. */
  readonly until: number;
  /** The coach's own event, when it is one. */
  readonly event: string | null;
}

/** Arrows and squares that belong to one position: a hint. */
export interface Marks {
  readonly fen: string;
  readonly arrows: readonly BoardArrow[];
  readonly squares: readonly string[];
}

/** An arrow of the player's, or a marked square when it ends where it began. A red mark on a square is a cross. */
export interface Stroke extends BoardArrow {
  /** The same for all squares that one loop went round. */
  readonly go?: number;
}

/** What the player has drawn, in that order, and on which position: it says nothing about any other. */
export interface Drawn {
  readonly fen: string;
  readonly strokes: readonly Stroke[];
  /** A question went to the coach with it. */
  readonly asked?: boolean;
}

/** What a page of the library says of the board beside it, in place of what is said of a board by itself. */
interface Caption {
  readonly left: string;
  /** Null leaves the place to Stockfish. */
  readonly right: string | null;
  /** Under the board, where its moves would stand. */
  readonly under: string;
}

/** A step of Stockfish's strength, 1 to 10, or the one measured to be nearest the player's own. */
export type Opponent = 'near' | number;

export interface Board {
  readonly id: string;
  readonly subject: Subject;
  /** What the player or the coach called it, over the name it has by itself. */
  readonly name: string | null;
  readonly line: Line;
  /** The player's own colour, whichever way the board is turned. */
  readonly side: Color;
  readonly orientation: Color;
  readonly trial: Trial | null;
  readonly show: Show | null;
  /** The move of the game the player is having another go at. */
  readonly retry: number | null;
  /** A hint, on the position it is for. */
  readonly clue: Marks | null;
  readonly drawn: Drawn | null;
  /** Who answers on a `play` board. Null when nobody does, and the player moves both sides. */
  readonly opponent: Opponent | null;
  /** An unsolved puzzle's best line has been asked for. */
  readonly revealed: boolean;
  /** The moves of a game are being played through, one after another. */
  readonly runs: boolean;
  /** Only while a page shows it: in a thread the board speaks for itself. */
  readonly caption?: Caption;
  /** The page that showed it, when there is more to do there than with this one thing. */
  readonly from?: 'progress';
}

// ---------- threads ----------

/** What the app begins by itself, without the coach. */
export type Begins =
  | { readonly kind: 'puzzles'; readonly request: TrainingSetRequest }
  | { readonly kind: 'play'; readonly opponent: Opponent }
  /** One of the player's games, at a move of it. */
  | { readonly kind: 'game'; readonly id: string; readonly ply: number }
  /** Reading a new player's games goes on where it stopped. */
  | { readonly kind: 'reading' }
  /** Their games from an earlier day on are brought in too. */
  | { readonly kind: 'older'; readonly since: string }
  /** This account is the player's. */
  | { readonly kind: 'account'; readonly site: PlayerSite; readonly username: string }
  /** The question is answered, and that is all. */
  | { readonly kind: 'nothing' };

/** An answer to press. `message` is what the player then says, and `start` or `begins` what the app does by itself instead of asking. */
export interface Choice {
  readonly label: string;
  readonly message: string;
  /** A second line, where the app wrote the words. */
  readonly detail: string | null;
  readonly start: WalkRequest | null;
  readonly begins?: Begins;
  /** Pressing it goes to this place of the app, and nothing is said. */
  readonly open?: AppPlace;
}

export interface Choices {
  readonly prompt: string | null;
  readonly options: readonly Choice[];
  /** The board of the puzzle or the lesson that they are about. At another board of the thread they wait. */
  readonly at?: string;
}

/** What the coach says by itself while the player solves or plays. */
export interface Watch {
  /** The player asked for it in this thread. */
  readonly asked: boolean;
  readonly said: readonly { readonly set: string; readonly puzzle: string | null; readonly reason: WatchReason; readonly text: string }[];
}

/**
 * How far the coach's newest answer has done its work here: a game set up, a board put beside another. It is kept
 * together with the boards, so that an answer that is read back goes on from there and does nothing twice.
 */
export interface Acted {
  /** The server's number for the answer. */
  readonly turn: number;
  /** How many of its events were acted on. The words are not counted. */
  readonly events: number;
  /** The board it is about. */
  readonly board: string;
  /** The second board that it has made. */
  readonly second: string | null;
}

/** The boards that lie beside each other, by their ids: the left one and the right one. */
export type Pair = readonly [string, string];

export interface Thread {
  readonly id: string;
  readonly color: ThreadColor;
  /** What the player called it. */
  readonly name: string | null;
  /** At least one. */
  readonly boards: readonly Board[];
  /** The board on show: the one that was touched last, where two lie beside each other. */
  readonly active: string;
  /** Two of its boards lie beside each other whenever one of them is on show. See `pairOf` in threads.ts. */
  readonly pair: Pair | null;
  /** The conversation. The server keeps the words; here they are only while the page is open. */
  readonly chat: ChatState;
  /** Whether the words are here: `kept` until they have been read from the server. */
  readonly words: 'kept' | 'reading' | 'here' | 'failed';
  /** The question whose answer had not come whole when this was kept, by its id. Null once the words have been read. */
  readonly cut: string | null;
  readonly acted: Acted | null;
  /** The server has yet to take the name and the colour that were given here. */
  readonly unshared: boolean;
  /** The first thing the player said, for the title. */
  readonly asked: string | null;
  readonly draft: string;
  /** The draft goes out by itself when the coach has finished. Whoever writes on in it takes that back. */
  readonly later?: boolean;
  /** What can be pressed to answer the coach, until something is said. */
  readonly choices: Choices | null;
  readonly watch: Watch;
  /** The coach has answered while the player was elsewhere. */
  readonly unread: boolean;
  /** Grows with every visit: the largest is the thread used last. In milliseconds, like the server's times. */
  readonly used: number;
  /** Where a hand has hung it among the other threads, in the same numbers as `used`, until it is used again. See `PUT_AWAY` in threads.ts. */
  readonly hangs: number | null;
  /** When a hand last changed it, in milliseconds. What changes by itself after that counts on by one, so that it is never newer than a hand. */
  readonly changed: number;
  /** What the server has of it, for the player's other devices. Null until it is there. */
  readonly carried: Carried | null;
}

/** A short sum of each part of a thread, by the part's name (`parts.ts`). */
export type Parts = Readonly<Record<string, string>>;

export interface Carried {
  /** The server's number for the change that this browser knows. */
  readonly rev: number;
  /** `Thread.changed` as it was then. While the two are the same there is nothing to send. */
  readonly changed: number;
  /** The thread as it was then, to tell afterwards which part has changed since, and on which device. */
  readonly parts: Parts;
}

export type LibraryView = 'play' | 'games' | 'puzzles' | 'lessons' | 'ai' | 'encyclopedia' | 'progress' | 'you';

/** Boards of which one is on show. */
export interface Look {
  readonly boards: readonly Board[];
  readonly active: string;
}

/** What a page of the library shows on the board. */
export interface PageLook extends Look {
  /** The page that has put it there. Another one can be open already, whose own is still on its way. */
  readonly of: LibraryView;
}

export interface Workspace {
  readonly threads: readonly Thread[];
  /** The thread on show, also under a page of the library. */
  readonly active: string;
  /** Deleted threads, the last one first, for Undo. */
  readonly closed: readonly Thread[];
  /** The page that is open in the sheet. */
  readonly library: LibraryView | null;
  /** The one thing that page has open, such as a note's id. */
  readonly at: string | null;
  readonly look: PageLook | null;
  /** What is typed on a page of the library. In a thread it belongs to the thread. */
  readonly draft: string;
  /** The conversations the server has, the newest first. Those that no thread here belongs to are threads in the list too. */
  readonly known: readonly ChatSummary[];
  /** The time of the last visit. */
  readonly visits: number;
}

// ---------- making them ----------

export function newBoard(id: string, subject: Subject, set: Partial<Board> = {}): Board {
  return {
    id,
    subject,
    name: null,
    line: { start: START_FEN, moves: [], cursor: 0 },
    side: 'white',
    orientation: 'white',
    trial: null,
    show: null,
    retry: null,
    clue: null,
    drawn: null,
    opponent: 'near',
    revealed: false,
    runs: false,
    ...set,
  };
}

export const PLAY: PlaySubject = { kind: 'play', label: null, goal: null, resigned: false, game: null, people: null, clock: null, warning: null, warned: null, takenTo: null, pasted: null, after: null, lead: 0, looked: null };

/** A board with every piece at home, for whatever the player does with it. */
export const freeBoard = (id: string, set: Partial<Board> = {}): Board => newBoard(id, PLAY, set);

export const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');
export const turnOf = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'black' : 'white');
export const colorName = (color: Color) => (color === 'white' ? 'White' : 'Black');
