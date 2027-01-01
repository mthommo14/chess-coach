// A small typed client for docs/api.md. Every call goes to `/api/...` on the dev server
// the app was loaded from, which proxies to the backend.

import { noteServerTime } from './clock';
import { dropEarly, takeEarly } from './early';
import { apiOrigin } from './origin';
import { playerHeaders } from './player';
import { coachIs, heard, missed } from './server';
import { isChatEvent } from './shapes';
import { isHosted, sessionEnded } from './site';
import { readChatStream, type ReadChatStreamResult } from './sse';
import { streamingFetch } from './stream';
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
  CodeSent,
  Encyclopedia,
  EncyclopediaFound,
  ErrorBody,
  ErrorCode,
  GameOutcome,
  GameReview,
  GameSort,
  GameSpeed,
  GamesPage,
  Health,
  Heard,
  Job,
  JobRequest,
  Kept,
  KeepGame,
  LastMoveBefore,
  KeptThread,
  KeptThreads,
  Lesson,
  LessonProgressRequest,
  LessonSummary,
  LevelName,
  MyAccount,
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
  WrongAbout,
  WrongMoveAnswer,
} from './types';

/** A failed API call, carrying the contract's error code and a message safe to show. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status: number | null,
    /** From when on it is worth trying again, by the server's clock. Null where it did not say. */
    readonly retryAt: string | null = null,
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

/** `player` is whom it is about, when that is not whoever the page is about. */
function callerHeaders(player?: string | null): Record<string, string> {
  const token = process.env.EXPO_PUBLIC_CHESS_COACH_TOKEN;
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...playerHeaders(player) };
}

const ERROR_CODES: ReadonlySet<string> = new Set([
  'unauthorized',
  'not_found',
  'bad_request',
  'expired',
  'conflict',
  'moved_on',
  'too_many',
  'closed',
  'full',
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
  if (isErrorBody(body)) return new ApiError(body.error.code, body.error.message, response.status, body.error.retry_at ?? null);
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
  noteServerTime(headers.get('Date'));
}

/** A request that is given up when it takes too long. */
async function requestJson<T>(
  path: string,
  { limit, signal, ...init }: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal; limit?: number; keepalive?: boolean; player?: string | null } = {},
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

/** The answer to what the page itself has asked for, if that went well. In every other case it is asked for again. */
async function goodOne(early: Promise<Response>, signal: AbortSignal): Promise<Response | null> {
  const stopped = new Promise<never>((_, stop) => signal.addEventListener('abort', () => stop(signal.reason), { once: true }));
  const response = await Promise.race([early.catch(() => null), stopped]);
  return response?.ok ? response : null;
}

async function answerTo<T>(path: string, init: { method?: string; body?: unknown; signal: AbortSignal; keepalive?: boolean; player?: string | null }): Promise<T> {
  if (init.method !== undefined) dropEarly();
  let response: Response;
  try {
    const early = init.method === undefined ? takeEarly(path) : null;
    response = (early && (await goodOne(early, init.signal))) ?? await fetch(apiUrl(path), {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...callerHeaders(init.player),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
      ...(init.keepalive ? { keepalive: true } : {}),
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

const post = <T>(path: string, body: unknown = {}) => requestJson<T>(path, { method: 'POST', body });
const chatPath = (id: string) => `/chat/${encodeURIComponent(id)}`;
const threadPath = (id: string) => `/threads/${encodeURIComponent(id)}`;
const walkPath = (id: string) => `/walks/${encodeURIComponent(id)}`;
const aiGamePath = (id: string) => `/ai-games/${encodeURIComponent(id)}`;

export const api = {
  health: async () => {
    const health = await requestJson<Health>('/health', { limit: HEALTH_MS });
    coachIs(health.claude);
    return health;
  },
  /** The hosted copy's sign-in. `ask` is what the answer had when the same address was asked for before. */
  askForCode: (email: string, ask: string | null) => post<CodeSent>('/sign-in/code', { email, ask }),
  /** The session is a cookie the browser keeps, so nothing comes back to hold on to. */
  signIn: (ask: string, code: string) => post<OkResponse>('/sign-in', { ask, code }),
  signOut: (everywhere = false) => requestJson<OkResponse>('/sign-out', { method: 'POST', body: everywhere ? { everywhere } : undefined }),
  /** Who is signed in, with what the page about the account shows. */
  account: () => requestJson<MyAccount>('/account'),
  changeAccount: (change: { readonly link_asked: true }) => requestJson<MyAccount>('/account', { method: 'PATCH', body: change }),
  /** Everything that belongs to it goes for good. */
  deleteAccount: () => requestJson<OkResponse>('/account', { method: 'DELETE' }),
  profile: () => requestJson<Profile>('/profile'),
  puzzleSets: async () => (await requestJson<{ sets: PuzzleSetSummary[] }>('/puzzle-sets')).sets,
  puzzleSet: (id: string) => requestJson<PuzzleSet>(`/puzzle-sets/${encodeURIComponent(id)}`),
  /** What an endless set has after the first `have` puzzles. It gets another when there is none. */
  morePuzzles: async (id: string, have: number) => (await post<{ puzzles: Puzzle[] }>(`/puzzle-sets/${encodeURIComponent(id)}/more`, { have })).puzzles,
  postAttempt: (attempt: AttemptRequest, player?: string | null) =>
    requestJson<OkResponse>('/attempts', { method: 'POST', body: attempt, player }),
  /** The conversation, with the same events of each answer that the stream of it let through. */
  chat: async (sessionId: string) =>
    (await requestJson<{ turns: ChatTurn[] }>(chatPath(sessionId))).turns.map((turn): ChatTurn => ({ ...turn, events: turn.events.filter(isChatEvent) })),
  interrupt: (sessionId: string) => post<OkResponse>(`${chatPath(sessionId)}/interrupt`),
  /** Keeps what the player says about an answer. Null takes it back. */
  hear: (sessionId: string, turn: number, said: Heard | null) =>
    requestJson<{ heard: Heard | null }>(`${chatPath(sessionId)}/turns/${turn}/heard`, { method: 'PUT', body: said ?? { verdict: null } }),
  /** Keeps that the player says something is wrong, in a line of their own. */
  sayWrong: (about: WrongAbout, words: string) => post<OkResponse>('/said-wrong', { ...about, words }),
  /** The player's conversations, the one used last first. `before` is the `next` of the page before. */
  chats: (before: string | null = null) => requestJson<ChatsPage>(`/chats?limit=100${before ? `&before=${encodeURIComponent(before)}` : ''}`),
  changeChat: (sessionId: string, change: { readonly name?: string | null; readonly color?: string | null }) =>
    requestJson<ChatSummary>(chatPath(sessionId), { method: 'PATCH', body: change }),
  deleteChat: (sessionId: string) => requestJson<OkResponse>(chatPath(sessionId), { method: 'DELETE' }),
  restoreChat: (sessionId: string) => post<ChatSummary>(`${chatPath(sessionId)}/restore`),
  /** The threads of the web app that some device has changed after `since`. */
  threads: (since: number) => requestJson<KeptThreads>(`/threads?since=${since}`),
  /** Gives `theirs` and keeps nothing when another device has changed the thread after `rev`. With `last` it still arrives when the page is being left, up to 64 KiB. */
  keepThread: (id: string, body: { readonly rev: number; readonly age: number; readonly thread: object }, last = false, player?: string | null) =>
    requestJson<{ rev: number; theirs: KeptThread | null }>(threadPath(id), { method: 'PUT', body, keepalive: last, player }),
  dropThread: (id: string, last = false, player?: string | null) => requestJson<{ rev: number }>(threadPath(id), { method: 'DELETE', keepalive: last, player }),
  startWalk: (request: WalkRequest) => post<Walk>('/walks', request),
  walks: async () => (await requestJson<{ walks: WalkSummary[] }>('/walks')).walks,
  walk: (id: string) => requestJson<Walk>(walkPath(id)),
  goWalk: (id: string, go: WalkGo) => post<Walk>(`${walkPath(id)}/go`, go),
  tryInWalk: (id: string, move: string) => post<WalkReply>(`${walkPath(id)}/try`, { move }),
  helpInWalk: (id: string, show: boolean) => post<WalkReply>(`${walkPath(id)}/help`, { show }),
  watch: (request: WatchRequest) => post<WatchAnswer>('/watch', request),
  aiPlayers: () => requestJson<AiPlayers>('/ai-players'),
  aiGames: () => requestJson<AiGamesPage>('/ai-games'),
  aiGame: (id: string) => requestJson<AiGame>(aiGamePath(id)),
  startAiGame: (request: AiGameRequest) => post<AiGame>('/ai-games', request),
  tellAiGame: (id: string, what: 'pause' | 'resume' | 'stop') => post<AiGame>(`${aiGamePath(id)}/${what}`),
  /** `seen` is how many moves the player saw, so that a move is never made in a position they did not see. */
  moveInAiGame: (id: string, move: string, seen: number) => post<AiGame>(`${aiGamePath(id)}/moves`, { move, seen }),
  brilliant: () => requestJson<BrilliantPage>('/brilliant'),
  startBrilliantToday: () => post<PuzzleSetSummary>('/brilliant/today'),
  whyBrilliant: (fen: string, move: string, before: LastMoveBefore | null = null) => post<BrilliantWhy>('/brilliant/why', { fen, move, ...before }),
  encyclopedia: () => requestJson<Encyclopedia>('/encyclopedia'),
  searchEncyclopedia: (words: string, signal?: AbortSignal) =>
    requestJson<EncyclopediaFound>(`/encyclopedia/search?q=${encodeURIComponent(words)}`, { signal }),
  /** The id of a note is its topic and its own name, with a slash between them. */
  note: (id: string) => requestJson<Note>(`/encyclopedia/${id.split('/').map(encodeURIComponent).join('/')}`),
  /** The player the page is about, with their level. */
  player: () => requestJson<PlayerDetails>('/player'),
  changePlayer: (change: PlayerChange) => requestJson<PlayerDetails>('/player', { method: 'PATCH', body: change }),
  /** Takes the account on Chess.com or Lichess away from the player, and its games for good. */
  unlink: () => requestJson<PlayerDetails>('/player/account', { method: 'DELETE' }),
  /** What the coach keeps about the player: the plan, and its notes. */
  kept: () => requestJson<Kept>('/notes'),
  /** A note or the plan, for good. */
  deleteKept: (id: string) => requestJson<OkResponse>(`/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Nothing is erased: `restorePlayer` brings them back. */
  removePlayer: () => requestJson<{ id: string }>('/player', { method: 'DELETE' }),
  removedPlayers: () => requestJson<{ players: RemovedPlayer[] }>('/players/removed'),
  restorePlayer: (id: string) => post<PlayerDetails>('/players/restore', { id }),
  /** Whether an account exists, and who it is, before anything is added. */
  lookUp: (site: PlayerSite, username: string) => post<Account>('/players/look-up', { site, username }),
  addPlayer: (player: NewPlayer) => post<PlayerDetails>('/players', player),
  /** `q` is words to find: an opponent, an opening. `yours` false gives the games of others that were kept. */
  games: (
    query: { readonly q?: string; readonly outcome?: GameOutcome; readonly speed?: GameSpeed; readonly yours?: boolean; readonly analysed?: boolean; readonly sort?: GameSort; readonly rising?: boolean; readonly limit: number; readonly offset?: number },
    signal?: AbortSignal,
  ) =>
    requestJson<GamesPage>(
      `/games?limit=${query.limit}&offset=${query.offset ?? 0}${query.outcome ? `&outcome=${query.outcome}` : ''}${query.speed ? `&time_class=${query.speed}` : ''}${query.yours === false ? '&yours=false' : ''}${query.analysed === undefined ? '' : `&analysed=${query.analysed}`}${query.sort ? `&sort=${query.sort}&order=${query.rising ? 'asc' : 'desc'}` : ''}${query.q ? `&q=${encodeURIComponent(query.q)}` : ''}`,
      { signal },
    ),
  game: (id: string) => requestJson<GameReview>(`/games/${encodeURIComponent(id)}`),
  /** A pasted game, or the address of one. Nothing is kept yet. */
  readGame: (text: string) => post<ReadGame>('/games/read', { text }),
  keepGame: (game: KeepGame) => post<{ id: string; job: Job }>('/games', game),
  jobs: async () => (await requestJson<{ jobs: Job[] }>('/jobs')).jobs,
  job: (id: string) => requestJson<Job>(`/jobs/${encodeURIComponent(id)}`),
  startJob: (job: JobRequest) => requestJson<Job>('/jobs', { method: 'POST', body: job }),
  /** A game against Stockfish on the app's own board, so that the path and the coach know of it. */
  keepPracticeGame: (id: string, game: PlayedGame) => requestJson<{ id: string; result: string | null }>(`/practice-games/${encodeURIComponent(id)}`, { method: 'PUT', body: game }),
  strength: () => requestJson<Strength>('/strength'),
  /** The ten steps of Stockfish as an opponent, the same for every player. */
  steps: async () => (await requestJson<{ steps: StockfishStep[] }>('/steps')).steps,
  progress: () => requestJson<ProgressReport>('/progress'),
  path: () => requestJson<Path>('/path'),
  /** Skips a step of the path, or takes it up again. The answer is the whole path. */
  skipStep: (id: string, skipped: boolean) => requestJson<Path>(`/path/${encodeURIComponent(id)}`, { method: 'PATCH', body: { skipped } }),
  trainingOptions: () => requestJson<TrainingOptions>('/training-options'),
  trainingStarts: (level: LevelName | null) => requestJson<PuzzleStarts>(`/training-starts${level ? `?level=${level}` : ''}`),
  tryMove: (game: string, ply: number, move: string) =>
    requestJson<TriedMove>(`/games/${encodeURIComponent(game)}/try`, { method: 'POST', body: { ply, move } }),
  wrongMove: (fen: string, move: string, before: LastMoveBefore | null) => post<WrongMoveAnswer>('/wrong-move', { fen, move, ...before }),
  makeTrainingSet: (request: TrainingSetRequest) =>
    requestJson<PuzzleSetSummary>('/training-sets', { method: 'POST', body: request }),
  lessons: async () => (await requestJson<{ lessons: LessonSummary[] }>('/lessons')).lessons,
  lesson: (id: string) => requestJson<Lesson>(`/lessons/${encodeURIComponent(id)}`),
  postLessonProgress: (body: LessonProgressRequest, player?: string | null) =>
    requestJson<OkResponse>('/lesson-progress', { method: 'POST', body, player }),
};

/**
 * Sends one chat turn and calls `onEvent` for each server-sent event as it arrives.
 * Rejects with ApiError when the turn cannot start (for example `409` while a turn runs,
 * or the backend being unreachable). Resolves with `completed: false` when the stream
 * closed before `done`, also because `signal` stopped it.
 */
export async function streamChat(
  request: ChatRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<ReadChatStreamResult> {
  dropEarly();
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
  return readChatStream(response.body.getReader(), onEvent);
}
