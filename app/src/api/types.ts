// Types that mirror docs/api.md exactly. Keep field names in snake_case, as on the wire.

export type IsoTimestamp = string;

export type ErrorCode =
  | 'unauthorized'
  | 'not_found'
  | 'bad_request'
  | 'conflict'
  | 'unavailable'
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
  readonly counts: {
    readonly games: number;
    readonly analysed_games: number;
    readonly error_events: number;
    readonly clusters: number;
    readonly my_puzzles: number;
    readonly library_puzzles: number;
  };
}

export interface Profile {
  readonly player: {
    readonly username: string;
    readonly rapid_rating: number;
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
}

export type BoardMode = 'free' | BoardEventKind | 'puzzle';
export type MoveBy = 'me' | 'coach' | 'puzzle';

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

export interface BoardAnswer extends Move {
  readonly event_id: string;
}

/** The Practice board as the app sends it with a chat message. */
export interface BoardState {
  readonly mode: BoardMode;
  readonly event_id: string | null;
  readonly puzzle: BoardPuzzle | null;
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
  | { readonly event: 'board'; readonly data: BoardEvent }
  | {
      readonly event: 'error';
      readonly data: { readonly code: ErrorCode; readonly message: string };
    }
  | { readonly event: 'done'; readonly data: Record<string, never> };

export type ChatEventName = ChatEvent['event'];

export type AttemptResult = 'solved' | 'failed' | 'skipped';

export interface AttemptRequest {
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
