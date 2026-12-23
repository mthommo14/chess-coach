// Types that mirror docs/api.md exactly. Keep field names in snake_case, as on the wire.

export type IsoTimestamp = string;

export type ErrorCode =
  | 'unauthorized'
  | 'not_found'
  | 'bad_request'
  | 'conflict'
  | 'moved_on'
  | 'too_many'
  | 'unavailable'
  | 'signed_out'
  | 'internal';

export interface ErrorBody {
  readonly error: { readonly code: ErrorCode; readonly message: string };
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

export type PuzzleSource = 'mine' | 'lichess';
export type PuzzleKind = 'tactic' | 'safe_move';
export type PuzzleFlavour = 'missed_chance' | 'refute_mine' | 'safe_move' | 'library';
export type Color = 'white' | 'black';
export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export interface ClusterRef {
  readonly id: number;
  readonly title: string;
}

export interface PuzzleGame {
  readonly id: string;
  readonly url: string;
  readonly ended_at: IsoTimestamp;
  readonly opponent: string;
  readonly opponent_rating: number;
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
}

export interface PuzzleSetSummary {
  readonly id: string;
  readonly title: string;
  readonly rationale: string;
  readonly created_at: IsoTimestamp;
  readonly count: number;
  readonly attempted: number;
  readonly solved_first_try: number;
  /** The set's first position, for a small board beside it. An older backend leaves both out. */
  readonly first_fen?: string | null;
  readonly orientation?: Color | null;
}

export interface PuzzleSet extends PuzzleSetSummary {
  readonly puzzles: readonly Puzzle[];
}

export interface ClusterFeature {
  readonly feature: string;
  readonly share: number;
  readonly lift: number;
}

export interface Cluster {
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

export interface Health {
  readonly ok: boolean;
  readonly version: string;
  readonly claude: 'ready' | 'unavailable';
  /** The copy on the internet, which cannot fetch or analyse games. */
  readonly hosted: boolean;
  /** Always true when it is not hosted. */
  readonly signed_in: boolean;
  /** Null until this browser has signed in. */
  readonly counts: {
    readonly games: number;
    readonly analysed_games: number;
    readonly error_events: number;
    readonly clusters: number;
    readonly my_puzzles: number;
    readonly library_puzzles: number;
  } | null;
}

export interface Profile {
  readonly player: {
    readonly username: string;
    readonly name: string;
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
}

export type BoardMode = 'free' | BoardEventKind | 'puzzle' | 'lesson';
/** Who played a move: `engine` is Stockfish as the opponent, and `lesson` a move of the lesson's own line. */
export type MoveBy = 'me' | 'coach' | 'puzzle' | 'engine' | 'lesson';

export interface BoardMove extends Move {
  readonly by: MoveBy;
}

export interface WrongMove extends Move {
  readonly fen: string;
}

export type BoardPuzzleStatus = 'solving' | 'solved' | 'failed' | 'skipped' | 'summary';

export interface BoardPuzzle {
  readonly set_id: string;
  readonly puzzle_id: string | null;
  readonly index: number;
  readonly status: BoardPuzzleStatus;
  readonly wrong_moves: readonly WrongMove[];
  readonly hints: number;
  readonly revealed: boolean;
}

/** The opening lesson on the board: `learn` steps through a line, and `drill` plays it from memory. */
export interface BoardLesson {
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
  | { readonly event: 'session'; readonly data: { readonly session_id: string } }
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
  | {
      readonly event: 'error';
      readonly data: { readonly code: ErrorCode; readonly message: string };
    }
  | { readonly event: 'done'; readonly data: Record<string, never> };

export type ChatEventName = ChatEvent['event'];

export type AttemptResult = 'solved' | 'failed' | 'skipped';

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

// ---------- games, reviews and progress (the desktop screens) ----------

export type GameOutcome = 'won' | 'lost' | 'drew';
export type TimeClass = 'rapid' | 'blitz' | 'bullet' | 'daily';
/** Chess.com's bands of expected points lost. */
export type MoveLabel = 'Best' | 'Excellent' | 'Good' | 'Inaccuracy' | 'Mistake' | 'Blunder';

export interface GameSummary {
  readonly id: string;
  readonly url: string;
  readonly ended_at: IsoTimestamp;
  readonly time_class: TimeClass;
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
}

export interface GamesPage {
  readonly games: readonly GameSummary[];
  readonly total: number;
  readonly player: string;
  readonly newest_game: IsoTimestamp | null;
  /** Rapid games newer than the newest analysed one. */
  readonly waiting: number;
  readonly fetched_at: IsoTimestamp | null;
}

export interface GameReport {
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
  readonly label: MoveLabel;
  readonly win_before: number;
  readonly win_after: number;
  readonly comment: string;
  readonly line: readonly ToldMove[];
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
  readonly report: GameReport | null;
  readonly moments: readonly ReviewMoment[];
  readonly moves: readonly ReviewMove[];
  readonly depth: number | null;
  readonly player: string;
}

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface Job {
  readonly id: string;
  readonly kind: 'refresh' | 'game';
  readonly game_id: string | null;
  readonly status: JobStatus;
  readonly step: string | null;
  readonly done: number;
  readonly total: number;
  readonly error: string | null;
  readonly created_at: IsoTimestamp;
  readonly updated_at: IsoTimestamp;
}

export type JobRequest =
  | { readonly kind: 'refresh'; readonly days?: number }
  | { readonly kind: 'game'; readonly game: string };

export type TrainingSource = 'mix' | 'mine' | 'library';

export type TrainingSetRequest =
  | {
      readonly count: number;
      readonly pattern?: string;
      readonly theme?: string;
      readonly source: TrainingSource;
      readonly harder?: number;
      /** A move the player has just looked at, whose puzzles are left out. */
      readonly just_seen?: { readonly game_id: string; readonly ply: number };
    }
  | { readonly game_id: string; readonly ply?: number };

export interface TrainingPattern {
  readonly pattern: string;
  readonly title: string;
  readonly meaning: string;
}

export interface PracticeGame {
  readonly id: string;
  readonly game_id: string | null;
  readonly ply: number | null;
  readonly color: Color;
  readonly level: number;
  readonly start_fen: string;
  readonly fen: string;
  readonly moves: readonly Move[];
  readonly line: string;
  readonly your_turn: boolean;
  readonly stockfish_played: string | null;
  readonly result: string | null;
}

export type PracticeGameRequest =
  | { readonly game_id: string; readonly ply: number; readonly level: number }
  | { readonly fen: string; readonly color?: Color; readonly level: number };

/** The player's move that cost the most in a practice game. */
export interface CostliestMove extends Move {
  /** Its place in the practice game's moves. */
  readonly index: number;
  readonly move: string;
  readonly fen: string;
  readonly label: MoveLabel;
  readonly win_before: number;
  readonly win_after: number;
  readonly comment: string;
  /** The move and what it runs into, from `fen`. */
  readonly line: readonly ToldMove[];
  readonly best_line: readonly ToldMove[];
}

export interface PracticeComparison {
  readonly id: string;
  readonly color: Color;
  readonly result: string | null;
  readonly moves_played: number;
  readonly win_at_start: number;
  readonly win_now: number;
  readonly depth: number;
  readonly costliest: CostliestMove | null;
  readonly game: {
    readonly outcome: GameOutcome;
    readonly opponent: string;
    readonly win_at_same_move: number | null;
  } | null;
}

export interface ProgressMistake extends TrainingPattern {
  readonly count: number;
  readonly games: number;
  readonly points_lost: number;
  readonly share_of_loss: number;
  readonly often: readonly { readonly context: string; readonly count: number }[];
}

export interface TrendGroup {
  readonly games: number;
  readonly affected: number;
}

export interface CoachNote {
  readonly id: string;
  readonly kind: string;
  readonly text: string;
  readonly evidence: string | null;
  readonly status: string;
  readonly outcome: string | null;
  readonly created_at: IsoTimestamp;
  readonly updated_at: IsoTimestamp;
}

export interface ProgressReport {
  readonly analysed_games: number;
  readonly games_needed: number;
  readonly through: IsoTimestamp | null;
  readonly note: string | null;
  readonly mistakes: readonly ProgressMistake[];
  readonly stories: readonly { readonly story: string; readonly title: string; readonly games: number }[];
  readonly trend: {
    readonly pattern: string;
    readonly title: string;
    readonly games_needed: number;
    readonly analysed: number;
    readonly recent: TrendGroup | null;
    readonly previous: TrendGroup | null;
  } | null;
  readonly clock: { readonly seconds: number; readonly move: number; readonly eligible: number; readonly met: number };
  readonly goals: readonly CoachNote[];
  readonly checks: readonly CoachNote[];
}

/** Which step of Stockfish's strength gives away about as much a move as the player does. */
export interface Strength {
  /** Null until enough games are analysed. */
  readonly level: number | null;
  /** How surely it is that step and not the next: the player's own average is only known so well. */
  readonly confidence: 'good' | 'fair' | 'low' | null;
  /** Analysed rapid games of the player's it rests on, and how many it takes. */
  readonly games: number;
  readonly games_needed: number;
}

// ---------- games between two models ----------

export interface AiPlayer {
  readonly model: string;
  readonly name: string;
  readonly accuracy: number | null;
  readonly labels: Readonly<Partial<Record<MoveLabel, number>>>;
}

/** What the model said and what Stockfish says. Stockfish's part is null until the game has been analysed. */
export interface AiMove extends Move {
  readonly ply: number;
  /** The model's own reason, written before Stockfish saw the move. */
  readonly said: string;
  readonly seconds: number;
  /** The illegal moves it tried first. */
  readonly refused: readonly string[];
  readonly label?: MoveLabel | null;
  /** White's evaluation after the move. */
  readonly eval_cp?: number | null;
  readonly best?: string | null;
  readonly comment?: string | null;
}

export interface AiGameSummary {
  readonly id: string;
  readonly white: AiPlayer;
  readonly black: AiPlayer;
  readonly effort: string;
  readonly started_at: IsoTimestamp;
  readonly result: string;
  readonly ended_by: string;
  /** The loser's costliest move; null in a draw. */
  readonly turning_ply: number | null;
  readonly plies?: number;
}

export interface AiGame extends AiGameSummary {
  readonly moves: readonly AiMove[];
}

// ---------- opening lessons ----------

export interface LessonMove extends Move {
  readonly by: 'you' | 'opponent';
  readonly note: string | null;
  readonly win: number;
  readonly popularity: number | null;
  readonly games: number;
  readonly source: 'book' | 'games' | 'engine';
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
