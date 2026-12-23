// A small typed client for docs/api.md. Every call goes to `/api/...` on the dev server
// the app was loaded from, which proxies to the backend.

import { fetch as streamingFetch } from 'expo/fetch';

import { apiOrigin } from './origin';
import { playerHeaders } from './player';
import { isHosted, sessionEnded } from './site';
import { readChatStream, type ReadChatStreamResult } from './sse';
import type {
  AiGame,
  AiGameSummary,
  AttemptRequest,
  ChatEvent,
  ChatRequest,
  ErrorBody,
  ErrorCode,
  GameOutcome,
  GameReview,
  GameSpeed,
  GamesPage,
  Health,
  Job,
  JobRequest,
  Lesson,
  LessonProgressRequest,
  LessonSummary,
  OkResponse,
  PracticeComparison,
  PracticeGame,
  PracticeGameRequest,
  Profile,
  ProgressReport,
  PuzzleSet,
  PuzzleSetSummary,
  TrainingPattern,
  TrainingSetRequest,
  TriedMove,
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
    ? "Can't reach the coach. Check your internet connection, then try again."
    : "Can't reach the coach. Check that your PC is on and ChessBrain is running, then try again.";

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

async function requestJson<T>(
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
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
    throw new ApiError('unavailable', unreachableMessage(), null);
  }
  if (!response.ok) throw await errorFromResponse(response);
  return (await response.json()) as T;
}

export const api = {
  health: (signal?: AbortSignal) => requestJson<Health>('/health', { signal }),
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
  postAttempt: (attempt: AttemptRequest) =>
    requestJson<OkResponse>('/attempts', { method: 'POST', body: attempt }),
  interrupt: (sessionId: string) =>
    requestJson<OkResponse>(`/chat/${encodeURIComponent(sessionId)}/interrupt`, {
      method: 'POST',
      body: {},
    }),
  games: (query: { readonly outcome?: GameOutcome; readonly speed?: GameSpeed; readonly limit: number; readonly offset?: number }, signal?: AbortSignal) =>
    requestJson<GamesPage>(
      `/games?limit=${query.limit}&offset=${query.offset ?? 0}${query.outcome ? `&outcome=${query.outcome}` : ''}${query.speed ? `&time_class=${query.speed}` : ''}`,
      { signal },
    ),
  game: (id: string, signal?: AbortSignal) => requestJson<GameReview>(`/games/${encodeURIComponent(id)}`, { signal }),
  jobs: async (signal?: AbortSignal) => (await requestJson<{ jobs: Job[] }>('/jobs', { signal })).jobs,
  job: (id: string, signal?: AbortSignal) => requestJson<Job>(`/jobs/${encodeURIComponent(id)}`, { signal }),
  startJob: (job: JobRequest) => requestJson<Job>('/jobs', { method: 'POST', body: job }),
  progress: (signal?: AbortSignal) => requestJson<ProgressReport>('/progress', { signal }),
  trainingPatterns: async (signal?: AbortSignal) =>
    (await requestJson<{ patterns: TrainingPattern[] }>('/training-options', { signal })).patterns,
  tryMove: (game: string, ply: number, move: string) =>
    requestJson<TriedMove>(`/games/${encodeURIComponent(game)}/try`, { method: 'POST', body: { ply, move } }),
  makeTrainingSet: (request: TrainingSetRequest) =>
    requestJson<PuzzleSetSummary>('/training-sets', { method: 'POST', body: request }),
  startPracticeGame: (request: PracticeGameRequest) =>
    requestJson<PracticeGame>('/practice-games', { method: 'POST', body: request }),
  practiceGame: (id: string, signal?: AbortSignal) =>
    requestJson<PracticeGame>(`/practice-games/${encodeURIComponent(id)}`, { signal }),
  /** `seen` is how many moves the board shows; `moved_on` comes back when the game has a different number. */
  practiceMove: (id: string, move: string, seen: number) =>
    requestJson<PracticeGame>(`/practice-games/${encodeURIComponent(id)}/moves`, { method: 'POST', body: { move, seen } }),
  practiceTakeBack: (id: string, seen: number) =>
    requestJson<PracticeGame>(`/practice-games/${encodeURIComponent(id)}/take-back`, { method: 'POST', body: { seen } }),
  practiceComparison: (id: string, signal?: AbortSignal) =>
    requestJson<PracticeComparison>(`/practice-games/${encodeURIComponent(id)}/comparison`, { signal }),
  lessons: async (signal?: AbortSignal) => (await requestJson<{ lessons: LessonSummary[] }>('/lessons', { signal })).lessons,
  lesson: (id: string, signal?: AbortSignal) => requestJson<Lesson>(`/lessons/${encodeURIComponent(id)}`, { signal }),
  aiGames: async (signal?: AbortSignal) => (await requestJson<{ games: AiGameSummary[] }>('/ai-games', { signal })).games,
  aiGame: (id: string, signal?: AbortSignal) => requestJson<AiGame>(`/ai-games/${encodeURIComponent(id)}`, { signal }),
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
    throw new ApiError('unavailable', unreachableMessage(), null);
  }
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
