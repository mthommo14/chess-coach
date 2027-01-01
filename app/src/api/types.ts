// Types that mirror docs/api.md exactly. Keep field names in snake_case, as on the wire.

type IsoTimestamp = string;

export type ErrorCode =
  | 'unauthorized'
  | 'not_found'
  | 'bad_request'
  | 'expired'
  | 'conflict'
  | 'moved_on'
  | 'too_many'
  | 'closed'
  | 'full'
  | 'unavailable'
  | 'signed_out'
  | 'internal';

export interface ErrorBody {
  /** `retry_at` is from when on it is worth trying again, where waiting helps. */
  readonly error: { readonly code: ErrorCode; readonly message: string; readonly retry_at?: IsoTimestamp | null };
}

export interface Move {
  readonly uci: string;
  readonly san: string;
}

export interface AcceptableMove extends Move {
  /** The mover's win chance from 0 to 100 after this move. */
  readonly win: number;
}

export interface PlayedMove extends Move {
  /** Expected points lost, from 0 to 1. */
  readonly loss: number;
}

type PuzzleSource = 'mine' | 'lichess';
type PuzzleKind = 'tactic' | 'safe_move';
type PuzzleFlavour = 'missed_chance' | 'refute_mine' | 'safe_move' | 'library';
export type Color = 'white' | 'black';
type GamePhase = 'opening' | 'middlegame' | 'endgame';

interface ClusterRef {
  readonly id: number;
  readonly title: string;
}

export interface PuzzleGame {
  readonly id: string;
  /** Where the game can be opened. Null for a pasted game that has no address. */
  readonly url: string | null;
  readonly ended_at: IsoTimestamp;
  readonly opponent: string;
  /** Null when a pasted game does not say it. */
  readonly opponent_rating: number | null;
  readonly my_color: Color;
  readonly move_no: number;
}

export interface Puzzle {
  readonly id: string;
  readonly source: PuzzleSource;
  readonly kind: PuzzleKind;
  readonly flavour: PuzzleFlavour;
  readonly fen: string;
  readonly orientation: Color;
  readonly lead_in: Move | null;
  readonly fen_before_lead_in: string | null;
  /** The player's own game from its first move up to `fen_before_lead_in`, in UCI. Only a set that is asked for by itself has it. */
  readonly game_so_far?: { readonly start_fen: string; readonly moves: readonly string[] } | null;
  readonly solution: readonly Move[];
  readonly acceptable: readonly AcceptableMove[];
  readonly played: PlayedMove | null;
  readonly refutation: readonly Move[];
  readonly themes: readonly string[];
  readonly rating: number | null;
  readonly opening: string | null;
  readonly phase: GamePhase;
  readonly cluster: ClusterRef | null;
  readonly game: PuzzleGame | null;
  readonly explanation: string;
  /** Filled when the answer is a brilliant move. It gives the answer away, so it is shown only afterwards. */
  readonly brilliant?: Brilliant | null;
}

export type BrilliantKind = 'underpromotion' | 'queen' | 'left' | 'exchange' | 'check' | 'capture' | 'quiet';

/** Why a move is brilliant, by the rule in docs/api.md. */
export interface Brilliant {
  readonly kind: BrilliantKind;
  readonly title: string;
  readonly gives: string | null;
  readonly square: string;
  readonly cost: number;
  readonly score: number;
  readonly reasons: readonly string[];
}

/** A brilliant move of the player's own games, played or missed. */
export interface BrilliantMove extends Move {
  readonly game: PuzzleGame;
  readonly ply: number;
  readonly fen: string;
  readonly lead_in: Move | null;
  readonly fen_before_lead_in: string | null;
  readonly found: boolean;
  readonly played: Move;
  readonly win_after: number;
  readonly win_otherwise: number;
  readonly brilliant: Brilliant;
  readonly puzzle_id: string | null;
}

export interface PuzzleSetSummary {
  readonly id: string;
  readonly title: string;
  readonly rationale: string;
  readonly created_at: IsoTimestamp;
  readonly count: number;
  /** How many of them come from the player's own games. An older backend leaves it out. */
  readonly mine?: number | null;
  readonly attempted: number;
  readonly solved_first_try: number;
  /** How many ended with a good move that was not the answer. An older backend leaves it out. */
  readonly good?: number;
  /** The set's first position, for a small board beside it. An older backend leaves both out. */
  readonly first_fen?: string | null;
  readonly orientation?: Color | null;
  /** It gets another puzzle whenever the last one is done, and `count` is how many it has had. */
  readonly endless?: boolean;
}

export interface PuzzleSet extends PuzzleSetSummary {
  readonly puzzles: readonly Puzzle[];
}

interface ClusterFeature {
  readonly feature: string;
  readonly share: number;
  readonly lift: number;
}

interface Cluster {
  readonly id: number;
  readonly title: string;
  readonly summary: string;
  readonly advice: string;
  readonly events: number;
  readonly games: number;
  readonly share_of_loss: number;
  readonly top_features: readonly ClusterFeature[];
  readonly puzzle_count: number;
}

/** Someone whose games are here. */
export interface Player {
  readonly id: string;
  /** Null for someone who plays without an account, whose `username` is "". */
  readonly site: PlayerSite | null;
  readonly username: string;
  readonly name: string | null;
  /** The IANA name of the zone their days and times are shown in. */
  readonly time_zone: string;
  /** The kind of game their numbers are about. */
  readonly time_class: TimeClass;
  /** The day from which their games are here, such as "2026-09-27". Null without an account, and for a player from the settings. */
  readonly since: string | null;
  /** Added in the app, so they can be removed there. On the hosted copy it also says that their games are fetched and looked at for them. */
  readonly added_here: boolean;
}

export type PlayerSite = 'chess.com' | 'lichess';

/** An account on Chess.com or Lichess, before anything is added. */
export interface Account {
  readonly site: PlayerSite;
  readonly username: string;
  readonly name: string | null;
  readonly title: string | null;
  readonly url: string;
  readonly joined_at: IsoTimestamp | null;
  readonly last_online_at: IsoTimestamp | null;
  /** Null for a kind they have not played. */
  readonly ratings: Readonly<Record<TimeClass, number | null>>;
  readonly level: LevelName | null;
  /** The player here who has this account already. */
  readonly player_id: string | null;
}

/** Somebody to add. Without a level it goes by the rating of the account, and is not known where there is none. */
export interface NewPlayer {
  readonly site: PlayerSite | null;
  readonly username: string | null;
  /** The day from which games are brought in. It goes with an account only. */
  readonly since?: string;
  readonly name: string | null;
  readonly level: LevelName | null;
  readonly time_zone: string | null;
}

/** Somebody who was removed and can be brought back. */
export interface RemovedPlayer {
  readonly id: string;
  readonly name: string | null;
  readonly username: string;
  readonly site: PlayerSite | null;
}

/** Only what changes. */
export type PlayerChange =
  | { readonly name?: string | null; readonly level?: LevelName | null; readonly time_zone?: string; readonly time_class?: TimeClass }
  | { readonly site: PlayerSite; readonly username: string; readonly since?: string }
  /** An earlier day than before, for older games. */
  | { readonly since: string };

/** Who is signed in on the hosted copy. */
export interface SignedIn {
  readonly email: string;
  /** The one whose players are those of the settings. */
  readonly owner: boolean;
  /** Whether the question about an account on Chess.com or Lichess was answered or closed, in any browser. */
  readonly link_asked: boolean;
}

export interface MyAccount extends SignedIn {
  readonly session_ends: IsoTimestamp;
  /** How many browsers are signed in, this one included. */
  readonly sessions: number;
  /** From when on an account on Chess.com or Lichess can be linked. Null when it can be now. */
  readonly link_from: IsoTimestamp | null;
}

/** A code to sign in with is on its way. */
export interface CodeSent {
  /** What the code belongs to. Only the browser that asked for it has this. */
  readonly ask: string;
  /** False when the one from a moment ago still works, and no other was sent. */
  readonly sent: boolean;
  readonly again_at: IsoTimestamp;
  readonly expires_at: IsoTimestamp;
}

export interface Health {
  readonly ok: boolean;
  readonly version: string;
  /** Which build of the app the server hands out. */
  readonly build: string;
  /** Unknown until the server has found out, some seconds after it starts. */
  readonly claude: 'ready' | 'unavailable' | 'unknown';
  /** The copy on the internet, where everybody has an account of their own. */
  readonly hosted: boolean;
  /** Always true when it is not hosted. */
  readonly signed_in: boolean;
  /** When the session of this browser on the hosted copy runs out by itself. */
  readonly session_ends: string | null;
  /** Null while nobody has signed in, and anywhere but on the hosted copy. */
  readonly account: SignedIn | null;
  /** Whose games are here, the usual player first. Empty until this browser has signed in. */
  readonly players: readonly Player[];
}

export interface Profile {
  readonly player: {
    readonly username: string;
    /** What the coach calls the player. Null when no name is set. */
    readonly name: string | null;
    readonly level: PlayerLevel;
    /** Null for a player with no rapid games yet. */
    readonly rapid_rating: number | null;
    readonly analysed_games: number;
    readonly analysed_from: IsoTimestamp;
    readonly analysed_to: IsoTimestamp;
  };
  readonly clusters: readonly Cluster[];
  readonly suggestions: readonly string[];
}

export type ArrowTone = 'good' | 'bad' | 'neutral';

export interface BoardArrow {
  readonly from: string;
  readonly to: string;
  readonly tone: ArrowTone;
}

export interface LineMove extends Move {
  readonly note: string | null;
}

export type BoardEventKind = 'position' | 'line' | 'find_move';

/** Something the coach put on the Practice board (the chat event `board`). */
export interface BoardEvent {
  readonly id: string;
  readonly kind: BoardEventKind;
  readonly fen: string;
  readonly orientation: Color;
  readonly caption: string;
  readonly arrows: readonly BoardArrow[];
  readonly highlights: readonly string[];
  readonly moves: readonly LineMove[];
  readonly prompt: string | null;
  readonly answers: readonly AcceptableMove[];
  readonly answer_kind: 'best' | 'safe' | null;
  /** How many moves of a line show what it is about; null plays them all. An older backend leaves it out. */
  readonly point?: number | null;
  /** Over the player's board, on it, or on a second one beside it. Left out by an older backend, which means `over`. */
  readonly place?: 'over' | 'here' | 'second';
  /** The moves that lead to the question of a `find_move`, played before it is asked. */
  readonly lead?: { readonly fen: string; readonly moves: readonly LineMove[] } | null;
  /** The step of a lesson on the board that this is. */
  readonly walk?: WalkPlace | null;
}

/** Answers to press in place of typing them. */
/** A place of the app that an answer opens: one of its pages, a new game with something chosen already, or a position to set up. */
export type AppPlace = 'play' | 'games' | 'puzzles' | 'lessons' | 'ai' | 'encyclopedia' | 'progress' | 'you' | 'new_game' | 'game_for_two' | 'set_up';

export interface ApiChoices {
  readonly prompt: string | null;
  readonly options: readonly { readonly label: string; readonly message: string; readonly open?: AppPlace }[];
}

// ---------- lessons on the board ----------

export type WalkHow = 'together' | 'you_play' | 'watch';
type WalkStatus = 'going' | 'paused' | 'part_done' | 'done';

/** Where the player is in a lesson on the board, as every step says it. */
export interface WalkPlace {
  readonly id: string;
  readonly title: string;
  readonly how: WalkHow;
  readonly part: string;
  readonly part_name: string;
  readonly step: number;
  readonly steps: number;
  readonly status: WalkStatus;
}

interface WalkPart {
  readonly id: string;
  readonly name: string;
  /** Null until it is worked out, while the player is in the part before it. */
  readonly steps: number | null;
  readonly done: boolean;
}

/** The position that stands for a row in a list, for a small picture beside it. */
export interface Picture {
  readonly fen: string;
  /** The side it is seen from. */
  readonly orientation: Color;
  /** The move that led to it, which has been played there already. */
  readonly last_move: Move | null;
}

export interface WalkSummary {
  readonly id: string;
  readonly title: string;
  readonly opening: { readonly name: string; readonly eco: string } | null;
  readonly note: string | null;
  readonly side: Color;
  readonly how: WalkHow;
  readonly parts: readonly WalkPart[];
  readonly part: string;
  readonly step: number;
  readonly steps: number;
  readonly status: WalkStatus;
  readonly updated_at: IsoTimestamp;
  /** Where the lesson stands. */
  readonly board: Picture | null;
}

export interface Walk extends Omit<WalkSummary, 'board'> {
  /** What the coach says at this step. */
  readonly says: string;
  readonly board: BoardEvent;
  readonly choices: ApiChoices | null;
}

/** What a lesson is made from: exactly one of `opening`, `note`, `line` and `step`. */
export interface WalkRequest {
  readonly opening?: string;
  readonly note?: string;
  readonly line?: { readonly fen: string; readonly moves: readonly string[]; readonly title: string };
  /** A step of the path that has boards of its own. */
  readonly step?: string;
  readonly how: WalkHow;
  readonly side?: Color | null;
  readonly session_id?: string | null;
}

export interface WalkGo {
  readonly to?: 'next' | 'back' | 'again' | 'start' | 'pause';
  readonly part?: string;
  readonly how?: WalkHow;
}

/** How the move tried in a lesson does, or a clue for it. */
export interface WalkReply {
  readonly result: 'right' | 'good' | 'wrong' | 'clue' | 'shown';
  readonly says: string;
  readonly line: readonly ToldMove[];
  readonly arrows: readonly BoardArrow[];
  readonly highlights: readonly string[];
  readonly tries: number;
  readonly choices: ApiChoices | null;
}

/** A game against Stockfish that the coach has set up. */
export interface PlayStart {
  readonly id: string;
  readonly title: string;
  readonly fen: string;
  readonly color: Color;
  readonly level: number;
  /** With `queen` the first to promote a pawn has won. */
  readonly goal: 'win' | 'draw' | 'queen' | null;
  readonly place: 'here' | 'second';
  /** What each side has, and what every move adds. */
  readonly clock: { readonly minutes: number; readonly seconds: number } | null;
}

export type LevelName = 'new' | 'beginner' | 'club' | 'strong' | 'master';

interface PlayerLevel {
  readonly name: LevelName;
  readonly source: 'said' | 'rating' | 'unknown';
  readonly rating: number;
  readonly by_rating: LevelName | null;
}

/** A player with what is known about them (docs/api.md). */
export interface PlayerDetails extends Player {
  readonly level: PlayerLevel;
  /** Their newest rating of the kind of game they play most. */
  readonly rating: { readonly site: PlayerSite; readonly time_class: TimeClass; readonly value: number } | null;
  /** Every standard game that is here. */
  readonly games: number;
  readonly analysed_games: number;
  readonly fetched_at: IsoTimestamp | null;
  /** What would go with them when they are removed. */
  readonly saved: { readonly puzzle_sets: number; readonly attempts: number; readonly chats: number; readonly lessons: number; readonly notes: number };
  /** Their games are being fetched or looked at. */
  readonly job: Job | null;
}

/** The plan the player and the coach made. Its days follow one another, and `today` is the date where the player is. */
export interface TrainingPlan {
  readonly id: string;
  readonly title: string;
  readonly repeats: boolean;
  readonly days: readonly { readonly on: string; readonly what: string }[];
  readonly today: string;
  readonly created_at: IsoTimestamp;
}

export type NoteKind = 'goal' | 'session' | 'check' | 'preference';

/** Something the coach keeps in mind about the player, written to them. */
export interface KeptNote {
  readonly id: string;
  readonly kind: NoteKind;
  readonly text: string;
  readonly created_at: IsoTimestamp;
}

export interface Kept {
  readonly plan: TrainingPlan | null;
  readonly notes: readonly KeptNote[];
}

export type WatchReason = 'second_miss' | 'stuck' | 'hard' | 'missed' | 'set_done';

export interface WatchRequest {
  readonly board: BoardState;
  readonly seconds: number;
  readonly said: readonly { readonly puzzle_id: string | null; readonly reason: WatchReason }[];
}

export interface WatchAnswer {
  readonly say: { readonly reason: WatchReason; readonly text: string; readonly choices: ApiChoices | null } | null;
  readonly again_s: number | null;
}

type BoardMode = 'free' | BoardEventKind | 'puzzle' | 'lesson';
/** Who played a move: `engine` is Stockfish as the opponent, and `lesson` a move of the lesson's own line. */
export type MoveBy = 'me' | 'coach' | 'puzzle' | 'engine' | 'lesson';

export interface BoardMove extends Move {
  readonly by: MoveBy;
}

export interface WrongMove extends Move {
  readonly fen: string;
}

type BoardPuzzleStatus = 'solving' | 'solved' | 'good' | 'failed' | 'skipped' | 'summary';

export interface BoardPuzzle {
  /** Null while the puzzle is on the board of the library, before there is a set with it. */
  readonly set_id: string | null;
  readonly puzzle_id: string | null;
  readonly index: number;
  readonly status: BoardPuzzleStatus;
  readonly wrong_moves: readonly WrongMove[];
  readonly hints: number;
  readonly revealed: boolean;
  /** The move that the player was told is a good one, while they choose how to go on from it or look for the better one. */
  readonly good_move?: WrongMove | null;
  /** The remarks the coach made by itself during this puzzle. */
  readonly said?: readonly string[];
}

/** The opening lesson on the board: `learn` steps through a line, and `drill` plays it from memory. */
interface BoardLesson {
  readonly lesson_id: string;
  readonly line_id: string;
  readonly part: 'learn' | 'drill';
  readonly finished: boolean;
  readonly wrong_moves: readonly WrongMove[];
}

export interface BoardAnswer extends Move {
  readonly event_id: string;
}

/** The Practice board as the app sends it with a chat message. */
export type GameSpeed = 'rapid' | 'blitz' | 'bullet' | 'daily' | 'all';

export interface BoardGame {
  readonly game_id: string;
  readonly ply: number;
}

export interface BoardState {
  readonly mode: BoardMode;
  readonly event_id: string | null;
  readonly puzzle: BoardPuzzle | null;
  /** The reviewed game a `free` board was opened from, and the move. */
  readonly game?: BoardGame | null;
  readonly lesson?: BoardLesson | null;
  /** The lesson on the board that is on show, or waits under something else. */
  readonly walk?: { readonly id: string } | null;
  /** The player's own arrows and squares on the position on screen, in the order drawn. A question from before there were red crosses has none. */
  readonly drawn?: { readonly arrows: readonly { readonly from: string; readonly to: string }[]; readonly squares: readonly string[]; readonly crosses?: readonly string[] } | null;
  readonly orientation: Color;
  readonly start_fen: string;
  readonly moves: readonly BoardMove[];
  readonly fen: string;
  readonly answer: BoardAnswer | null;
}

export interface ChatRequest {
  readonly session_id: string | null;
  readonly message: string;
  readonly board?: BoardState;
}

export type ChatEvent =
  /** `turn` is the number of this question and its answer. */
  | { readonly event: 'session'; readonly data: { readonly session_id: string; readonly turn: number } }
  | { readonly event: 'text_delta'; readonly data: { readonly text: string } }
  | {
      readonly event: 'tool_start';
      readonly data: { readonly id: string; readonly name: string; readonly label: string };
    }
  | {
      readonly event: 'tool_end';
      readonly data: { readonly id: string; readonly ok: boolean; readonly summary: string };
    }
  | { readonly event: 'puzzle_set'; readonly data: { readonly set: PuzzleSetSummary } }
  | { readonly event: 'lesson'; readonly data: { readonly lesson: LessonSummary } }
  | { readonly event: 'board'; readonly data: BoardEvent }
  | { readonly event: 'choices'; readonly data: ApiChoices }
  | { readonly event: 'play'; readonly data: PlayStart }
  | { readonly event: 'watch'; readonly data: { readonly on: boolean } }
  | { readonly event: 'level'; readonly data: { readonly level: PlayerLevel } }
  | {
      readonly event: 'error';
      readonly data: { readonly code: ErrorCode; readonly message: string; readonly retry_at?: IsoTimestamp | null };
    }
  | { readonly event: 'done'; readonly data: Record<string, never> };

/** What the player says about an answer: `wrong` is not right, and `missed` is not what was asked. */
export type Verdict = 'helped' | 'wrong' | 'missed';

export interface Heard {
  readonly verdict: Verdict;
  /** One line of the player's own. */
  readonly words: string | null;
}

/** One question and its answer as the server kept them. `events` is empty while the turn is running. */
export interface ChatTurn {
  readonly id: number;
  readonly message: string;
  readonly board: BoardState | null;
  readonly status: 'running' | 'done' | 'stopped' | 'failed';
  readonly events: readonly ChatEvent[];
  readonly created_at: IsoTimestamp;
  readonly heard: Heard | null;
}

export type ChatEventName = ChatEvent['event'];

/** A conversation the server keeps, as the list of threads needs it. */
export interface ChatSummary {
  readonly session_id: string;
  readonly name: string | null;
  readonly color: string | null;
  /** The first thing the player said, cut; empty when it began with a move. */
  readonly message: string;
  readonly about: { readonly kind: 'game' | 'ai_game' | 'puzzles' | 'lesson' | 'walk'; readonly id: string; readonly title: string | null } | null;
  readonly board: Picture | null;
  readonly turns: number;
  readonly status: ChatTurn['status'];
  readonly started_at: IsoTimestamp;
  readonly used_at: IsoTimestamp;
}

export interface ChatsPage {
  readonly chats: readonly ChatSummary[];
  /** What `before` is for the older ones, or null when these are all. */
  readonly next: string | null;
}

/** A thread of the web app as some device sent it (`store/carry.ts`). `age` is how long ago a hand changed it, in milliseconds. */
export interface KeptThread {
  readonly id: string;
  readonly rev: number;
  readonly age: number;
  /** Null when it is deleted. What is in it is checked like everything that comes out of storage. */
  readonly thread: Readonly<Record<string, unknown>> | null;
}

export interface KeptThreads {
  readonly threads: readonly KeptThread[];
  /** The number of the newest change of any thread. */
  readonly rev: number;
  readonly more: boolean;
}

/** `good` is a move that is not the answer and keeps the chances the player had. It is neither solved nor failed. */
export type AttemptResult = 'solved' | 'good' | 'failed' | 'skipped';

export interface AttemptRequest {
  /** The same each time this result is sent, so that a repeat counts once. */
  readonly id?: string;
  readonly set_id: string | null;
  readonly puzzle_id: string;
  readonly result: AttemptResult;
  readonly first_try: boolean;
  readonly mistakes: number;
  readonly hints: number;
  readonly ms: number;
}

export interface OkResponse {
  readonly ok: true;
}

// ---------- games, reviews and progress (the web workspace) ----------

/** A game against Stockfish that was played in the app, with the moves of both sides. */
export interface PlayedGame {
  readonly fen: string;
  readonly color: Color;
  /** The step of Stockfish's strength. */
  readonly level: number;
  readonly moves: readonly string[];
  readonly resigned: boolean;
}

export type GameOutcome = 'won' | 'lost' | 'drew';
export type TimeClass = 'rapid' | 'blitz' | 'bullet' | 'daily';
/** How good a move was, in the words of `labels` in docs/shared.json. Only the review of a game has `Great` and `Miss`, and only once it is `labelled_by` the rules. */
export type MoveLabel = 'Great' | 'Best' | 'Excellent' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Miss' | 'Blunder';

export interface GameSummary {
  readonly id: string;
  /** Null for a game that was pasted without an address. */
  readonly url: string | null;
  readonly ended_at: IsoTimestamp;
  /** `other` is a game of others that was pasted. */
  readonly time_class: TimeClass | 'other';
  readonly time_control: string;
  readonly color: Color;
  readonly outcome: GameOutcome;
  readonly how: string | null;
  readonly rating: number | null;
  readonly opponent: string;
  readonly opponent_rating: number | null;
  readonly opening: string | null;
  readonly analysed: boolean;
  readonly story: string | null;
  readonly verdict: string | null;
  readonly accuracy: number | null;
  readonly opponent_accuracy: number | null;
  readonly mistakes: number | null;
  readonly blunders: number | null;
  readonly patterns: readonly string[];
  /** Played by the player, and not a game of others that was pasted. */
  readonly yours: boolean;
  /** "Morphy against Duke Karl", for a game of others. */
  readonly players: string | null;
  /** Where it turned, or its last position. */
  readonly board: Picture | null;
}

/** How a game went: a chance to win after every move, 0 to 100, and the move that turned it. */
export interface GameGraph {
  readonly win: readonly number[];
  readonly turned: number | null;
}

/** A game in the list. */
export interface GameRow extends GameSummary {
  /** The player's chances. Null for a game that is not analysed. */
  readonly graph: GameGraph | null;
}

export type GameSort = 'played' | 'opponent' | 'opening' | 'accuracy';

export interface GamesPage {
  readonly games: readonly GameRow[];
  readonly total: number;
  readonly player: string;
  readonly newest_game: IsoTimestamp | null;
  /** Rapid games newer than the newest analysed one. */
  readonly waiting: number;
  readonly fetched_at: IsoTimestamp | null;
}

interface GameReport {
  readonly accuracy_opening: number | null;
  readonly accuracy_middlegame: number | null;
  readonly accuracy_endgame: number | null;
  readonly worst_phase: GamePhase | null;
  readonly chances: number;
  readonly chances_taken: number;
  readonly best_win: number;
  readonly worst_win: number;
  readonly clock_move_20: number | null;
  readonly under_a_minute_from: number | null;
  readonly turning_ply: number | null;
}

export interface ReviewMoment {
  readonly ply: number;
  /** The move with its number, for example "7.Bxg8". */
  readonly move: string;
  readonly by: 'you' | 'opponent';
  readonly label: MoveLabel;
  readonly fen: string;
  readonly their_last_move: string | null;
  readonly win_before: number;
  readonly win_after: number;
  readonly best_move: string | null;
  readonly best_line: string | null;
  readonly clock_s: number | null;
  readonly spent_s: number | null;
  readonly pattern: string | null;
  readonly contexts: readonly string[];
}

/** A move of a line, with one sentence for the player about what it does, and what the moved piece now attacks when that is its point. */
export interface ToldMove extends Move {
  readonly says: string;
  readonly attacks: readonly string[];
}

/** What a wrong answer to a puzzle runs into: the move, then the reply until the damage is done. */
export interface WrongMoveAnswer extends Move {
  readonly fen: string;
  /** `null` for a sound move that is not the answer: nothing a puzzle refuses is called good. */
  readonly label: MoveLabel | null;
  readonly win_before: number;
  readonly win_after: number;
  /** Why it is bad, or how bad where there is no reason to give, and what it comes to. */
  readonly comment: string;
  /** The reason alone, for who has been told the chances already. */
  readonly why: string | null;
  readonly line: readonly ToldMove[];
}

/** The other side's last move before a position, and the position it was played in: to take back is not the same as to take. */
export interface LastMoveBefore {
  readonly lead_in: string;
  readonly fen_before_lead_in: string;
}

/** What a move's label does not say: it is still in the opening book, a sound move that offers material, or a mate missed or allowed in a game already won or lost. */
export type MoveMark = 'book' | 'brilliant' | 'missed_mate' | 'allowed_mate';

export interface ReviewMove extends Move {
  readonly ply: number;
  readonly fen_before: string;
  readonly label: MoveLabel;
  readonly by: 'you' | 'opponent';
  /** White's evaluation after the move. */
  readonly eval_cp: number;
  /** The player's win chance after the move. */
  readonly win: number;
  readonly best: string | null;
  readonly clock_s: number | null;
  readonly spent_s: number | null;
  readonly puzzles: readonly string[];
  readonly mark: MoveMark | null;
  /** One sentence about the move, by fixed rules. */
  readonly comment: string;
  /** "A close call between Mistake and Miss." Null for a label that is clear. */
  readonly close_call: string | null;
  /** One sentence on what Stockfish's move does, when there is something to say. */
  readonly best_comment: string | null;
  /** Stockfish's line from the position before the move; empty when the move was its choice. */
  readonly best_line: readonly ToldMove[];
  /** Stockfish's line after the move. */
  readonly reply_line: readonly ToldMove[];
  /** A move the review stops at. */
  readonly stop: boolean;
}

/** Another try at a move of a reviewed game, judged the way the review judges moves. */
export interface TriedMove extends Move {
  readonly fen: string;
  readonly label: MoveLabel;
  readonly mark: MoveMark | null;
  readonly eval_cp: number;
  readonly comment: string;
  readonly reply_line: readonly ToldMove[];
  /** It is the move from the game. */
  readonly played: boolean;
}

export interface GameReview extends GameSummary {
  /** The `rules` that know Great and Miss, or for a game they have not judged yet the `bands` of the win chance that a move lost. Null for one that is not analysed. */
  readonly labelled_by: 'bands' | 'rules' | null;
  /** Like `mistakes` and `blunders` here, which count the labels that this review shows. */
  readonly misses: number | null;
  readonly report: GameReport | null;
  readonly moments: readonly ReviewMoment[];
  readonly moves: readonly ReviewMove[];
  /** Every move of a game that is not analysed, and empty for one that is. */
  readonly line: readonly Move[];
  /** The longest opening of the book that was played, by the name a lesson on it starts with. */
  readonly opening_played: string | null;
  /** Where it began, which can be a set-up position. */
  readonly start_fen: string;
  readonly depth: number | null;
  readonly player: string;
}

/** A game that was pasted, before it is kept. */
export interface ReadGame {
  /** It was played with the player's own account, so it has a review of its own. */
  readonly id: string | null;
  readonly from: 'pgn' | PlayerSite;
  readonly white: string | null;
  readonly black: string | null;
  readonly result: GameResult | null;
  readonly date: string | null;
  readonly event: string | null;
  readonly time_control: string | null;
  /** The side the player had, when their username is on it. */
  readonly yours: Color | null;
  readonly start_fen: string;
  readonly fen: string;
  readonly moves: readonly Move[];
  readonly pgn: string;
  /** How many further games were in the text. */
  readonly more: number;
}

export type GameResult = '1-0' | '0-1' | '1/2-1/2';

export interface KeepGame {
  readonly pgn: string;
  /** Whose eyes the review is written for. */
  readonly side: Color;
  readonly yours: boolean;
  /** Only for a game that does not say it itself. */
  readonly result: GameResult | null;
}

type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface Job {
  readonly id: string;
  /** `first` is a new player's games, and `labels` gives the moves of analysed games their labels after any of the others. */
  readonly kind: 'refresh' | 'game' | 'first' | 'labels';
  readonly game_id: string | null;
  readonly status: JobStatus;
  readonly step: string | null;
  readonly done: number;
  readonly total: number;
  readonly error: string | null;
  /**
   * How many analysed games are on the screens already, for `first`, and for a `refresh` of the hosted copy once its first
   * turn is over. For `game` it is 1 once its whole review is there, and for `labels` how many games have them.
   */
  readonly ready: number | null;
  /** How many players come before this one on the hosted copy. Null when it is their turn, or where that does not apply. */
  readonly ahead: number | null;
  /** The computer that does the work has not been heard of. The work is kept for when it is back. */
  readonly asleep: boolean;
  readonly created_at: IsoTimestamp;
  readonly updated_at: IsoTimestamp;
}

export type JobRequest =
  | { readonly kind: 'first' }
  | { readonly kind: 'refresh'; readonly days?: number }
  | { readonly kind: 'game'; readonly game: string };

export type TrainingSource = 'mix' | 'mine' | 'library';

export type TrainingSetRequest =
  | {
      readonly count: number;
      /** What it is called, in place of a name from what is in it. */
      readonly title?: string;
      readonly pattern?: string;
      readonly theme?: string;
      /** Only half of the puzzles have the theme, and nothing says which. */
      readonly mixed?: boolean;
      /** An opening of the puzzle library, as a note of the encyclopedia names it. */
      readonly opening?: string;
      readonly source?: TrainingSource;
      readonly harder?: number;
      /** That level's ratings in place of the player's own. */
      readonly level?: LevelName;
      /** Only puzzles whose answer is a brilliant move of this kind. */
      readonly brilliant?: BrilliantKind | 'any';
      /** The puzzle to begin with, because the player has its position in front of them. */
      readonly first?: string;
      /** The newest set of the same name goes on, when it has puzzles left. */
      readonly go_on?: boolean;
      /** Practice that goes on for as long as the player likes. */
      readonly endless?: boolean;
      /** Only the puzzles that are due to come back. */
      readonly again?: boolean;
      /** A move the player has just looked at, whose puzzles are left out. */
      readonly just_seen?: { readonly game_id: string; readonly ply: number };
    }
  | { readonly game_id: string; readonly ply?: number };

export interface TrainingPattern {
  readonly pattern: string;
  readonly title: string;
  readonly meaning: string;
}

export interface TrainingOptions {
  readonly patterns: readonly TrainingPattern[];
  /** The puzzles that went wrong and come back: how many are due now, when the next one is, and how long each waits at first. */
  readonly again: { readonly due: number; readonly first: PuzzleStart | null; readonly next_at: IsoTimestamp | null; readonly after_days: number };
}

/** A puzzle nobody has solved yet, as it stands on the board: nothing in it tells the answer. */
export interface PuzzleStart {
  readonly puzzle_id: string;
  readonly fen: string;
  readonly orientation: Color;
  readonly rating: number | null;
  /** The move that led to it, in UCI. */
  readonly last_move: string | null;
}

/** One to begin with for each kind of brilliant move and each theme that has any at the level. */
export interface PuzzleStarts {
  readonly kinds: Readonly<Partial<Record<BrilliantKind, PuzzleStart>>>;
  readonly themes: Readonly<Record<string, PuzzleStart>>;
}

/** Something a step of the path opens. `start` has all that it takes. */
export type PathDo = { readonly label: string; readonly done: boolean } & (
  | { readonly kind: 'walk'; readonly start: WalkRequest }
  | { readonly kind: 'puzzles'; readonly start: TrainingSetRequest }
  | { readonly kind: 'play'; readonly start: Pick<PlayStart, 'title' | 'fen' | 'color' | 'level' | 'goal'> }
  | { readonly kind: 'ask'; readonly start: { readonly message: string } }
);

export interface PathStep {
  readonly id: string;
  readonly title: string;
  /** What the player can do after it. */
  readonly can: string;
  readonly minutes: number;
  readonly state: 'open' | 'going' | 'known' | 'shaky';
  readonly skipped: boolean;
  /** Why it is there, with the player's own numbers when there are any. */
  readonly why: string;
  readonly progress: string | null;
  /** The place in `do` of the one to offer first, or null when enough was done for today. */
  readonly next: number | null;
  readonly do: readonly PathDo[];
  readonly notes: readonly { readonly id: string; readonly title: string }[];
  readonly board: Picture | null;
}

/** What this player could learn next, and where they stand. */
export interface Path {
  readonly level: LevelName;
  /** `desk` has no order: ways of working for a master. */
  readonly kind: 'path' | 'desk';
  readonly title: string;
  readonly says: string;
  /** The step to offer, by its id. */
  readonly now: string | null;
  /** The notes whose lesson was gone through to the end, however long ago. */
  readonly taught: readonly string[];
  readonly steps: readonly PathStep[];
}

export interface ProgressMistake extends TrainingPattern {
  readonly count: number;
  readonly games: number;
  readonly points_lost: number;
  readonly share_of_loss: number;
  readonly often: readonly { readonly context: string; readonly count: number }[];
  /** The newest of them, and the position it was made in. */
  readonly newest: { readonly game_id: string; readonly ply: number } | null;
  readonly board: Picture | null;
}

interface TrendGroup {
  readonly games: number;
  readonly affected: number;
}

/** Games after one another, with how accurate they were. */
interface ProgressBlock {
  readonly from: IsoTimestamp;
  readonly to: IsoTimestamp;
  readonly games: number;
  readonly accuracy: number;
  /** Half of the 95% range of the average. */
  readonly margin: number;
  readonly mistakes_per_game: number;
  /** How many of the games have the mistake named in `trend`. */
  readonly affected: number;
}

interface ThemeRate {
  readonly theme: string;
  readonly title: string;
  readonly tried: number;
  readonly first_try: number;
  /** Null below `enough` puzzles. */
  readonly rate: number | null;
}

/** An analysed game, as a dot over time. */
export interface ProgressGame {
  readonly id: string;
  readonly ended_at: IsoTimestamp;
  readonly accuracy: number;
  readonly outcome: GameOutcome;
}

/** How the games that began with the same moves went, analysed or not. */
export interface Beginning {
  readonly color: Color;
  /** "1.e4 e5 2.Nf3" */
  readonly moves: string;
  readonly name: string | null;
  readonly games: number;
  readonly won: number;
  readonly drew: number;
  readonly lost: number;
  readonly board: Picture | null;
}

/** How many of the lost games were decided in one part of the game. */
export interface LostPart {
  readonly phase: 'opening' | 'middlegame' | 'endgame';
  readonly games: number;
  /** The move that turned the newest of them. */
  readonly newest: { readonly game_id: string; readonly ply: number } | null;
}

export interface ProgressReport {
  readonly analysed_games: number;
  readonly games_needed: number;
  readonly time_class: TimeClass;
  readonly mistakes: readonly ProgressMistake[];
  readonly trend: {
    readonly pattern: string;
    readonly title: string;
    readonly games_needed: number;
    readonly analysed: number;
    readonly recent: TrendGroup | null;
    readonly previous: TrendGroup | null;
  } | null;
  readonly over_time: {
    readonly games_each: number;
    /** The oldest first, at most six. */
    readonly blocks: readonly ProgressBlock[];
    readonly change: 'better' | 'worse' | 'unclear' | null;
    readonly says: string | null;
  };
  /** The analysed games one by one, the oldest first, at most the newest 400. */
  readonly games: readonly ProgressGame[];
  /** At most four with White, and then four with Black. */
  readonly beginnings: readonly Beginning[];
  readonly lost_in: { readonly games: number; readonly parts: readonly LostPart[] };
  readonly puzzles: {
    /** Without those that ended with a good move, which `good` counts. An older backend leaves that out. */
    readonly tried: number;
    readonly good?: number;
    readonly first_try: number;
    readonly rate: number | null;
    readonly enough: number;
    readonly themes: readonly ThemeRate[];
  };
  readonly lessons: {
    readonly lines: number;
    readonly learned: number;
    readonly due: readonly {
      readonly lesson_id: string;
      readonly title: string;
      readonly line_id: string;
      readonly name: string;
      readonly last_at: IsoTimestamp;
      readonly last_mistakes: number;
    }[];
    readonly next_due_at: IsoTimestamp | null;
  };
  readonly days_in_a_row: number;
}

/** Which step of Stockfish's strength gives away about as much a move as the player does. */
export interface Strength {
  /** From the player's level until enough games are analysed. */
  readonly level: number;
  /** How surely it is that step and not the next: the player's own average is only known so well. Null until enough games are analysed. */
  readonly confidence: 'good' | 'fair' | 'low' | null;
  /** Analysed rapid games of the player's it rests on, and how many it takes. */
  readonly games: number;
  readonly games_needed: number;
}

interface StepBase {
  /** 1 to 10. */
  readonly step: number;
  /** How far Stockfish looks. */
  readonly depth: number;
}

/** A step that makes a beginner's mistakes on purpose: `engine/src/chess_coach/steps.py` says how. */
export interface BeginnerStep extends StepBase {
  readonly thinks_of: number;
  readonly sees: number;
  readonly taste: number;
}

/** A step that is Stockfish's own Skill Level, 0 to 20. */
interface SkillStep extends StepBase {
  readonly skill: number;
}

export type StockfishStep = BeginnerStep | SkillStep;

// ---------- opening lessons ----------

export interface LessonMove extends Move {
  readonly by: 'you' | 'opponent';
  readonly note: string | null;
  readonly win: number;
  readonly popularity: number | null;
  readonly games: number;
  readonly source: 'note' | 'book' | 'games' | 'engine';
}

export interface LessonLine {
  readonly id: string;
  readonly name: string;
  readonly moves: readonly LessonMove[];
  readonly drills: number;
  readonly last_mistakes: number | null;
}

export interface LessonSummary {
  readonly id: string;
  readonly title: string;
  readonly opening: { readonly name: string; readonly eco: string };
  readonly side: Color;
  readonly line_count: number;
  readonly drilled_lines: number;
  readonly puzzle_set_id: string | null;
  readonly created_at: IsoTimestamp;
  /** The end of what all its lines share. */
  readonly board: Picture | null;
}

export interface LessonLeave {
  readonly fen: string;
  readonly move: Move;
  readonly by: 'you' | 'opponent';
  readonly lesson_moves: readonly Move[];
  readonly games: number;
}

export interface Lesson extends LessonSummary {
  readonly intro: string;
  readonly lines: readonly LessonLine[];
  readonly your_record: {
    readonly games: number;
    readonly wins: number;
    readonly draws: number;
    readonly losses: number;
    readonly last_played: IsoTimestamp | null;
    readonly leaves: readonly LessonLeave[];
  } | null;
  readonly links: readonly { readonly label: string; readonly url: string }[];
}

export interface LessonProgressRequest {
  /** The same each time this result is sent, so that a repeat counts once. */
  readonly id?: string;
  readonly lesson_id: string;
  readonly line_id: string;
  readonly mistakes: number;
  readonly completed: true;
}

// ---------- games between AIs ----------

interface AiSide {
  readonly id: string;
  readonly name: string;
  readonly accuracy: number | null;
  readonly labels: Readonly<Partial<Record<MoveLabel, number>>>;
  readonly refused: number;
}

export interface AiMove extends Move {
  readonly ply: number;
  /** The side's own reason, written before Stockfish saw the move. */
  readonly said: string;
  readonly seconds: number | null;
  readonly refused: readonly string[];
  /** Stockfish's, and only there once the game is `done`. */
  readonly label?: MoveLabel | null;
  readonly eval_cp?: number | null;
  readonly best?: string | null;
  readonly comment?: string | null;
}

export type AiGameStatus = 'playing' | 'your_move' | 'paused' | 'reviewing' | 'done';

export interface AiGameSummary {
  readonly id: string;
  readonly status: AiGameStatus;
  readonly white: AiSide;
  readonly black: AiSide;
  readonly effort: string;
  readonly max_moves: number;
  readonly max_minutes: number;
  readonly minutes: number;
  readonly started_at: IsoTimestamp;
  readonly start_fen: string;
  readonly from: { readonly id: string; readonly ply: number } | null;
  readonly thinking: { readonly color: Color; readonly since: IsoTimestamp } | null;
  readonly pause: { readonly why: 'asked' | 'restarted' | 'trouble'; readonly message: string } | null;
  readonly result: '1-0' | '0-1' | '1/2-1/2' | '*' | null;
  readonly ended_by: string | null;
  readonly reviewed: number;
  readonly turning_ply: number | null;
}

/** A game in the list, which has none of the moves. */
export interface AiGameRow extends AiGameSummary {
  readonly plies: number;
  /** The last position. */
  readonly board: Picture | null;
  /** The move at `turning_ply`, such as "34.g3". */
  readonly turning_move: string | null;
  /** White's chances. Null until the game is `done`. */
  readonly graph: GameGraph | null;
}

export interface AiGame extends AiGameSummary {
  readonly moves: readonly AiMove[];
  readonly pgn: string;
}

export interface AiGamesPage {
  readonly games: readonly AiGameRow[];
  readonly running: string | null;
}

export interface AiPlayers {
  readonly can_start: boolean;
  readonly why_not: string | null;
  readonly players: readonly { readonly id: string; readonly name: string; readonly kind: 'claude' | 'stockfish' | 'you' }[];
  readonly efforts: readonly string[];
  readonly defaults: { readonly white: string; readonly black: string; readonly effort: string; readonly max_moves: number; readonly max_minutes: number };
}

export interface AiGameRequest {
  readonly white: string;
  readonly black: string;
  readonly effort?: string;
  readonly max_moves?: number;
  readonly max_minutes?: number;
  readonly fen?: string;
  readonly from?: { readonly id: string; readonly ply: number };
}

// ---------- brilliant moves ----------

export interface BrilliantPage {
  readonly rule: readonly string[];
  readonly kinds: readonly { readonly kind: BrilliantKind; readonly title: string; readonly meaning: string; readonly count: number }[];
  readonly levels: readonly {
    readonly level: LevelName;
    readonly low: number;
    readonly high: number;
    readonly count: number;
    readonly kinds: Readonly<Partial<Record<BrilliantKind, number>>>;
  }[];
  readonly level: LevelName;
  readonly today: (PuzzleStart & { readonly date: string; readonly set_id: string | null; readonly result: AttemptResult | null }) | null;
  readonly tried: number;
  readonly solved_first_try: number;
  readonly mine: {
    readonly found: { readonly count: number; readonly moves: readonly BrilliantMove[] };
    readonly missed: { readonly count: number; readonly moves: readonly BrilliantMove[] };
    /** What a set of the missed ones has now: those that are puzzles and not solved yet. */
    readonly to_solve: { readonly count: number; readonly first: PuzzleStart | null };
  };
}

/** What happens when the piece given up is taken, or left. */
export interface BrilliantLine extends Move {
  readonly comment: string;
  readonly line: readonly ToldMove[];
}

export interface BrilliantWhy extends Move {
  readonly fen: string;
  readonly brilliant: Brilliant | null;
  readonly comment: string;
  readonly if_taken: readonly BrilliantLine[];
  readonly if_refused: BrilliantLine | null;
}

// ---------- the encyclopedia ----------

export interface NoteSummary {
  readonly id: string;
  readonly topic: string;
  readonly title: string;
  readonly about: string;
  readonly level: 'beginner' | 'improver' | 'club' | 'expert' | 'everyone';
  /** It has something to show on a board, so it can be taught there. */
  readonly has_board: boolean;
  /** The position that stands for it in a list. */
  readonly board: Picture | null;
}

export interface Encyclopedia {
  readonly count: number;
  readonly topics: readonly { readonly id: string; readonly title: string; readonly about: string; readonly notes: readonly NoteSummary[] }[];
}

export interface EncyclopediaFound {
  readonly notes: readonly NoteSummary[];
  readonly openings: readonly { readonly name: string; readonly eco: string; readonly moves: readonly Move[] }[];
}

/** A position of a note, or a line to play through. */
export interface NoteBoard {
  readonly start_fen: string;
  readonly moves: readonly Move[];
  readonly orientation: Color;
  readonly verdict: string | null;
  /** The move to find first, on a board that is one to solve. */
  readonly answer: Move | null;
  /** What to call it, and what to ask, when the note says so. */
  readonly name: string | null;
  readonly question: string | null;
  readonly text: string;
}

export interface Note extends NoteSummary {
  readonly text: string;
  readonly practise: string | null;
  readonly boards: readonly NoteBoard[];
  readonly game: { readonly white: string; readonly black: string; readonly event: string; readonly year: number; readonly result: string; readonly source: string } | null;
  readonly opening: { readonly name: string; readonly eco: string } | null;
  readonly related: readonly NoteSummary[];
  readonly puzzles: readonly { readonly title: string; readonly theme: string | null; readonly opening: string | null; readonly count: number }[];
  readonly lessons: readonly LessonSummary[];
}
