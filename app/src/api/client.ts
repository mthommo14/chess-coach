// A small typed client for docs/api.md. Every call goes to `/api/...` on the dev server
// the app was loaded from, which proxies to the backend.

import { fetch as streamingFetch } from 'expo/fetch';

import { apiOrigin } from './origin';
import { playerHeaders } from './player';
import { coachIs, heard, missed } from './server';
import { isHosted, sessionEnded } from './site';
import { readChatStream, type ReadChatStreamResult } from './sse';
import type {
  Account,
  AiGame,
  AiGameRequest,
  AiGamesPage,
  AiPlayers,
  AttemptRequest,
  BrilliantPage,
  BrilliantWhy,
  ChatEvent,
  ChatRequest,
  ChatsPage,
  ChatSummary,
  ChatTurn,
  Encyclopedia,
  EncyclopediaFound,
  ErrorBody,
  ErrorCode,
  GameOutcome,
  GameReview,
  GameSpeed,
  GamesPage,
  Health,
  Heard,
  Job,
  JobRequest,
  Kept,
  KeepGame,
  Lesson,
  LessonProgressRequest,
  LessonSummary,
  LevelName,
  NewPlayer,
  Note,
  OkResponse,
  PlayedGame,
  Path,
  PlayerChange,
  PlayerDetails,
  PlayerSite,
  Profile,
  ProgressReport,
  Puzzle,
  PuzzleSet,
  RemovedPlayer,
  PuzzleSetSummary,
  PuzzleStarts,
  ReadGame,
  StockfishStep,
  Strength,
  TrainingOptions,
  TrainingSetRequest,
  TriedMove,
  Walk,
  WalkGo,
  WalkReply,
  WalkRequest,
  WalkSummary,
  WatchAnswer,
  WatchRequest,
  WrongMoveAnswer,
} from './types';

/** A failed API call, carrying the contract's error code and a message safe to show. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const unreachableMessage = () =>
  isHosted()
    ? 'ChessBrain does not answer. Check your internet connection, then try again.'
    : 'ChessBrain does not answer. Check that it is running on your PC, then try again.';

function apiUrl(path: string): string {
  return `${apiOrigin()}/api${path}`;
}

function callerHeaders(): Record<string, string> {
  const token = process.env.EXPO_PUBLIC_CHESS_COACH_TOKEN;
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...playerHeaders() };
}

const ERROR_CODES: ReadonlySet<string> = new Set([
  'unauthorized',
  'not_found',
  'bad_request',
  'conflict',
  'moved_on',
  'too_many',
  'unavailable',
  'signed_out',
  'internal',
]);

function isErrorBody(value: unknown): value is ErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const error = (value as { error: unknown }).error;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    ERROR_CODES.has((error as { code: string }).code) &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

async function errorFromResponse(response: {
  status: number;
  text(): Promise<string>;
}): Promise<ApiError> {
  if (response.status === 401) sessionEnded();
  let body: unknown = null;
  try {
    body = JSON.parse(await response.text());
  } catch {
    // Not JSON, for example an HTML error page from something in between.
  }
  if (isErrorBody(body)) return new ApiError(body.error.code, body.error.message, response.status);
  const code: ErrorCode =
    response.status === 401
      ? 'unauthorized'
      : response.status === 404
        ? 'not_found'
        : response.status === 409
          ? 'conflict'
          : response.status === 502 || response.status === 503 || response.status === 504
            ? 'unavailable'
            : 'internal';
  return new ApiError(
    code,
    code === 'unavailable'
      ? unreachableMessage()
      : `The coach answered with an unexpected error (HTTP ${response.status}).`,
    response.status,
  );
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** Longer than anything takes that is only read, and longer than Stockfish or another site needs for what is done. */
const READ_MS = 30_000;
const DO_MS = 90_000;
/** Whether the server is there at all is known sooner. */
const HEALTH_MS = 8000;

/** Notes that somebody answered, or that only something in between did, such as a proxy. */
function noteAnswer({ status, headers }: { readonly status: number; readonly headers: Pick<Headers, 'get'> }) {
  const build = headers.get('X-Chess-Build');
  if (build === null && (status === 502 || status === 503 || status === 504)) missed();
  else heard(build);
}

/** A request that is given up when it takes too long. */
async function requestJson<T>(
  path: string,
  { limit, signal, ...init }: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal; limit?: number } = {},
): Promise<T> {
  const own = new AbortController();
  const stop = () => own.abort();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    stop();
  }, limit ?? (init.method === undefined ? READ_MS : DO_MS));
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop);
  try {
    return await answerTo<T>(path, { ...init, signal: own.signal });
  } catch (error) {
    if (!late) throw error;
    // It can be slow with one thing and still be there. When it does not even say that it is there, it is away.
    if (path === '/health') missed();
    else void api.health().catch(() => undefined);
    throw new ApiError('unavailable', 'This is taking too long.', null);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

async function answerTo<T>(path: string, init: { method?: string; body?: unknown; signal: AbortSignal }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...callerHeaders(),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch (error) {
    if (isAbort(error)) throw error;
    missed();
    throw new ApiError('unavailable', unreachableMessage(), null);
  }
  noteAnswer(response);
  if (!response.ok) throw await errorFromResponse(response);
  return (await response.json()) as T;
}

const post = <T>(path: string, body: unknown = {}, signal?: AbortSignal) => requestJson<T>(path, { method: 'POST', body, signal });
const chatPath = (id: string) => `/chat/${encodeURIComponent(id)}`;
const walkPath = (id: string) => `/walks/${encodeURIComponent(id)}`;
const aiGamePath = (id: string) => `/ai-games/${encodeURIComponent(id)}`;

export const api = {
  health: async (signal?: AbortSignal) => {
    const health = await requestJson<Health>('/health', { signal, limit: HEALTH_MS });
    coachIs(health.claude);
    return health;
  },
  /** The hosted copy's sign-in. The session is a cookie the browser keeps, so nothing comes back to hold on to. */
  askForCode: (email: string) => requestJson<OkResponse>('/sign-in/code', { method: 'POST', body: { email } }),
  signIn: (email: string, code: string) => requestJson<OkResponse>('/sign-in', { method: 'POST', body: { email, code } }),
  /** Opens an invite link: signs this browser in for 30 days. */
  join: (secret: string, email: string) => requestJson<OkResponse>('/join', { method: 'POST', body: { secret, email } }),
  signOut: () => requestJson<OkResponse>('/sign-out', { method: 'POST' }),
  profile: (signal?: AbortSignal) => requestJson<Profile>('/profile', { signal }),
  puzzleSets: async (signal?: AbortSignal) =>
    (await requestJson<{ sets: PuzzleSetSummary[] }>('/puzzle-sets', { signal })).sets,
  puzzleSet: (id: string, signal?: AbortSignal) =>
    requestJson<PuzzleSet>(`/puzzle-sets/${encodeURIComponent(id)}`, { signal }),
  /** What an endless set has after the first `have` puzzles. It gets another when there is none. */
  morePuzzles: async (id: string, have: number) => (await post<{ puzzles: Puzzle[] }>(`/puzzle-sets/${encodeURIComponent(id)}/more`, { have })).puzzles,
  postAttempt: (attempt: AttemptRequest) =>
    requestJson<OkResponse>('/attempts', { method: 'POST', body: attempt }),
  chat: async (sessionId: string, signal?: AbortSignal) =>
    (await requestJson<{ turns: ChatTurn[] }>(chatPath(sessionId), { signal })).turns,
  interrupt: (sessionId: string) => post<OkResponse>(`${chatPath(sessionId)}/interrupt`),
  /** Keeps what the player says about an answer. Null takes it back. */
  hear: (sessionId: string, turn: number, said: Heard | null) =>
    requestJson<{ heard: Heard | null }>(`${chatPath(sessionId)}/turns/${turn}/heard`, { method: 'PUT', body: said ?? { verdict: null } }),
  /** The player's conversations, the one used last first. `before` is the `next` of the page before. */
  chats: (before: string | null = null, signal?: AbortSignal) =>
    requestJson<ChatsPage>(`/chats?limit=100${before ? `&before=${encodeURIComponent(before)}` : ''}`, { signal }),
  changeChat: (sessionId: string, change: { readonly name?: string | null; readonly color?: string | null }) =>
    requestJson<ChatSummary>(chatPath(sessionId), { method: 'PATCH', body: change }),
  deleteChat: (sessionId: string) => requestJson<OkResponse>(chatPath(sessionId), { method: 'DELETE' }),
  restoreChat: (sessionId: string) => post<ChatSummary>(`${chatPath(sessionId)}/restore`),
  startWalk: (request: WalkRequest) => post<Walk>('/walks', request),
  walks: async (signal?: AbortSignal) => (await requestJson<{ walks: WalkSummary[] }>('/walks', { signal })).walks,
  walk: (id: string, signal?: AbortSignal) => requestJson<Walk>(walkPath(id), { signal }),
  goWalk: (id: string, go: WalkGo) => post<Walk>(`${walkPath(id)}/go`, go),
  tryInWalk: (id: string, move: string) => post<WalkReply>(`${walkPath(id)}/try`, { move }),
  helpInWalk: (id: string, show: boolean) => post<WalkReply>(`${walkPath(id)}/help`, { show }),
  watch: (request: WatchRequest) => post<WatchAnswer>('/watch', request),
  aiPlayers: (signal?: AbortSignal) => requestJson<AiPlayers>('/ai-players', { signal }),
  aiGames: (signal?: AbortSignal) => requestJson<AiGamesPage>('/ai-games', { signal }),
  aiGame: (id: string, signal?: AbortSignal) => requestJson<AiGame>(aiGamePath(id), { signal }),
  startAiGame: (request: AiGameRequest) => post<AiGame>('/ai-games', request),
  tellAiGame: (id: string, what: 'pause' | 'resume' | 'stop') => post<AiGame>(`${aiGamePath(id)}/${what}`),
  /** `seen` is how many moves the player saw, so that a move is never made in a position they did not see. */
  moveInAiGame: (id: string, move: string, seen: number) => post<AiGame>(`${aiGamePath(id)}/moves`, { move, seen }),
  brilliant: (signal?: AbortSignal) => requestJson<BrilliantPage>('/brilliant', { signal }),
  startBrilliantToday: () => post<PuzzleSetSummary>('/brilliant/today'),
  /** `before` is the move that led to the position, when it is known: to take back is not the same as to take. */
  whyBrilliant: (fen: string, move: string, before: { readonly lead_in: string; readonly fen_before_lead_in: string } | null = null) => post<BrilliantWhy>('/brilliant/why', { fen, move, ...before }),
  encyclopedia: (signal?: AbortSignal) => requestJson<Encyclopedia>('/encyclopedia', { signal }),
  searchEncyclopedia: (words: string, signal?: AbortSignal) =>
    requestJson<EncyclopediaFound>(`/encyclopedia/search?q=${encodeURIComponent(words)}`, { signal }),
  /** The id of a note is its topic and its own name, with a slash between them. */
  note: (id: string, signal?: AbortSignal) => requestJson<Note>(`/encyclopedia/${id.split('/').map(encodeURIComponent).join('/')}`, { signal }),
  /** The player the page is about, with their level. */
  player: (signal?: AbortSignal) => requestJson<PlayerDetails>('/player', { signal }),
  changePlayer: (change: PlayerChange) => requestJson<PlayerDetails>('/player', { method: 'PATCH', body: change }),
  /** What the coach keeps about the player: the plan, and its notes. */
  kept: (signal?: AbortSignal) => requestJson<Kept>('/notes', { signal }),
  /** A note or the plan, for good. */
  deleteKept: (id: string) => requestJson<OkResponse>(`/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Nothing is erased: `restorePlayer` brings them back. */
  removePlayer: () => requestJson<{ id: string }>('/player', { method: 'DELETE' }),
  removedPlayers: () => requestJson<{ players: RemovedPlayer[] }>('/players/removed'),
  restorePlayer: (id: string) => post<PlayerDetails>('/players/restore', { id }),
  /** Whether an account exists, and who it is, before anything is added. */
  lookUp: (site: PlayerSite, username: string, signal?: AbortSignal) => post<Account>('/players/look-up', { site, username }, signal),
  addPlayer: (player: NewPlayer) => post<PlayerDetails>('/players', player),
  /** `q` is words to find: an opponent, an opening. `yours` false gives the games of others that were kept. */
  games: (query: { readonly q?: string; readonly outcome?: GameOutcome; readonly speed?: GameSpeed; readonly yours?: boolean; readonly limit: number; readonly offset?: number }, signal?: AbortSignal) =>
    requestJson<GamesPage>(
      `/games?limit=${query.limit}&offset=${query.offset ?? 0}${query.outcome ? `&outcome=${query.outcome}` : ''}${query.speed ? `&time_class=${query.speed}` : ''}${query.yours === false ? '&yours=false' : ''}${query.q ? `&q=${encodeURIComponent(query.q)}` : ''}`,
      { signal },
    ),
  game: (id: string, signal?: AbortSignal) => requestJson<GameReview>(`/games/${encodeURIComponent(id)}`, { signal }),
  /** A pasted game, or the address of one. Nothing is kept yet. */
  readGame: (text: string, signal?: AbortSignal) => post<ReadGame>('/games/read', { text }, signal),
  keepGame: (game: KeepGame) => post<{ id: string; job: Job }>('/games', game),
  jobs: async (signal?: AbortSignal) => (await requestJson<{ jobs: Job[] }>('/jobs', { signal })).jobs,
  job: (id: string, signal?: AbortSignal) => requestJson<Job>(`/jobs/${encodeURIComponent(id)}`, { signal }),
  startJob: (job: JobRequest) => requestJson<Job>('/jobs', { method: 'POST', body: job }),
  /** A game against Stockfish on the app's own board, so that the path and the coach know of it. */
  keepPracticeGame: (id: string, game: PlayedGame) => requestJson<{ id: string; result: string | null }>(`/practice-games/${encodeURIComponent(id)}`, { method: 'PUT', body: game }),
  strength: (signal?: AbortSignal) => requestJson<Strength>('/strength', { signal }),
  /** The ten steps of Stockfish as an opponent, the same for every player. */
  steps: async (signal?: AbortSignal) => (await requestJson<{ steps: StockfishStep[] }>('/steps', { signal })).steps,
  progress: (signal?: AbortSignal) => requestJson<ProgressReport>('/progress', { signal }),
  path: (signal?: AbortSignal) => requestJson<Path>('/path', { signal }),
  /** Skips a step of the path, or takes it up again. The answer is the whole path. */
  skipStep: (id: string, skipped: boolean) => requestJson<Path>(`/path/${encodeURIComponent(id)}`, { method: 'PATCH', body: { skipped } }),
  trainingOptions: (signal?: AbortSignal) => requestJson<TrainingOptions>('/training-options', { signal }),
  trainingStarts: (level: LevelName | null, signal?: AbortSignal) => requestJson<PuzzleStarts>(`/training-starts${level ? `?level=${level}` : ''}`, { signal }),
  tryMove: (game: string, ply: number, move: string) =>
    requestJson<TriedMove>(`/games/${encodeURIComponent(game)}/try`, { method: 'POST', body: { ply, move } }),
  wrongMove: (fen: string, move: string) => requestJson<WrongMoveAnswer>('/wrong-move', { method: 'POST', body: { fen, move } }),
  makeTrainingSet: (request: TrainingSetRequest) =>
    requestJson<PuzzleSetSummary>('/training-sets', { method: 'POST', body: request }),
  lessons: async (signal?: AbortSignal) => (await requestJson<{ lessons: LessonSummary[] }>('/lessons', { signal })).lessons,
  lesson: (id: string, signal?: AbortSignal) => requestJson<Lesson>(`/lessons/${encodeURIComponent(id)}`, { signal }),
  postLessonProgress: (body: LessonProgressRequest) =>
    requestJson<OkResponse>('/lesson-progress', { method: 'POST', body }),
};

/**
 * Sends one chat turn and calls `onEvent` for each server-sent event as it arrives.
 * Rejects with ApiError when the turn cannot start (for example `409` while a turn runs,
 * or the backend being unreachable). Resolves with `completed: false` when the stream
 * closed before `done`.
 */
export async function streamChat(
  request: ChatRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<ReadChatStreamResult> {
  let response: Awaited<ReturnType<typeof streamingFetch>>;
  try {
    response = await streamingFetch(apiUrl('/chat'), {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        ...callerHeaders(),
      },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (isAbort(error)) throw error;
    missed();
    throw new ApiError('unavailable', unreachableMessage(), null);
  }
  noteAnswer(response);
  if (!response.ok) throw await errorFromResponse(response);
  if (!response.body) {
    throw new ApiError('internal', 'The coach sent an empty reply.', response.status);
  }
  try {
    return await readChatStream(response.body.getReader(), onEvent);
  } catch (error) {
    if (isAbort(error) || signal?.aborted) throw error;
    if (error instanceof ApiError) throw error;
    // A dropped connection mid-stream reads as an early close.
    if (error instanceof TypeError) return { completed: false };
    throw error;
  }
}
