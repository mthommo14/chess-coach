// What the coach says and offers in somebody's very first threads: what could suit them, how the reading of their games
// goes, and what the newest of them turned on. Pure.
import type { GameReview, Job, LevelName, PlayerSite, ReviewMove, WalkRequest } from '@/api/types';
import type { AssistantItem, AssistantPart } from '@/features/chat/chatReducer';

import { momentsOf } from '../../reviewModel';
import type { Begins, Choice, Choices } from '../../store/model';
import { SITE_NAME } from './visit';

const begins = (label: string, detail: string | null, what: Begins): Choice => ({ label, message: `${label}.`, detail, start: null, begins: what });
const only = (...options: readonly Choice[]): Choices => ({ prompt: null, options });

// ---------- who has never played ----------

export const FIRST_LESSON: WalkRequest = { note: 'first-steps/1-pawn', how: 'together' };
/** For when it could not be begun at once. */
export const BEGIN_PAWN: Choices = only({ label: 'Begin with the pawn', message: 'Begin with the pawn.', detail: null, start: FIRST_LESSON });

// ---------- who knows the rules ----------

export const SUITS = 'Shall we find out what suits you?';

/** A first opening for each level. The server knows a lesson for each of these names. */
const OPENING: Readonly<Partial<Record<LevelName, string>>> = { beginner: 'Italian Game', club: 'Vienna Game', strong: 'Catalan Opening' };

/** Puzzles, something to learn and a game: whatever is pressed also tells what suits them. */
export function suits(level: LevelName): Choices {
  const opening = OPENING[level];
  const lesson: Choice = opening
    ? { label: 'Teach me an opening', message: 'Teach me an opening.', detail: `The ${opening}, move by move`, start: { opening, how: 'together' } }
    : { label: 'Show me how a game is won', message: 'Show me how a game is won.', detail: 'Check and mate, on the board', start: { note: 'first-steps/7-check-and-mate', how: 'together' } };
  return only(
    begins('Give me a few puzzles', 'Five that fit how much you have played', { kind: 'puzzles', request: { count: 5, source: 'library' } }),
    lesson,
    begins('Play a game with me', 'Against Stockfish, near your level', { kind: 'play', opponent: 'near' }),
  );
}

// ---------- whose games are being read ----------

/** The one message about the reading. It is put right where it stands as the work goes on. */
export const READING = 'first:reading';
/** What came of it, which is said once. */
export const FOUND = 'first:found';

function said(id: string, text: string, doing: string | null = null): AssistantItem {
  const parts: AssistantPart[] = [{ kind: 'text', id: `${id}:t`, text }];
  if (doing !== null) parts.push({ kind: 'tool', id: `${id}:d`, toolId: '', name: 'first', label: doing, status: 'running', summary: null });
  return { kind: 'assistant', id, createdAt: new Date().toISOString(), status: doing === null ? 'done' : 'streaming', parts };
}

/** What the server has said of the work: "Analysing your newest rapid games, 2 of 4". */
export function doingWords(job: Pick<Job, 'step' | 'done' | 'total'> | null): string {
  if (!job?.step) return 'Fetching your games';
  return job.total > 0 ? `${job.step}, ${job.done} of ${job.total}` : job.step;
}

/** `meanwhile` is whether there is something on the board to do until then. */
export const readingItem = (doing: string, meanwhile: boolean): AssistantItem =>
  said(READING, `I am reading your newest games. The first ones are ready in a few minutes.${meanwhile ? ' Try this while you wait.' : ''}`, doing);

export const PUZZLES_MEANWHILE: Choices = only(begins('A few puzzles while I wait', null, { kind: 'puzzles', request: { count: 5, source: 'library' } }));

/** The same message once there is nothing more to wait for. */
export const readItem = (none = false): AssistantItem => said(READING, none ? 'I have looked for your games.' : 'I have read your newest games. The older ones follow by themselves.');
export const stoppedItem = (why: string): AssistantItem => said(READING, `I could not go on reading your games. ${why}`);
export const AGAIN: Choices = only(begins('Try again', null, { kind: 'reading' }));

/** The move the game turned on: the moment that changed the chances most. Null when nothing decided it. */
export function turningPoint(review: Pick<GameReview, 'moments' | 'moves'>): ReviewMove | null {
  const before = ({ ply }: ReviewMove) => review.moves[ply - 2]?.win ?? 50;
  const swing = (move: ReviewMove) => Math.abs(move.win - before(move));
  const moments = momentsOf(review).flatMap((ply) => review.moves[ply - 1] ?? []);
  return moments.reduce<ReviewMove | null>((best, move) => (best && swing(best) >= swing(move) ? best : move), null);
}

/** What the coach has found in the newest game, with the way to it. */
export function foundIn(review: Pick<GameReview, 'id' | 'moments' | 'moves' | 'opponent'>): { readonly item: AssistantItem; readonly choices: Choices } {
  const move = turningPoint(review);
  const words = move ? `It turned on move ${Math.ceil(move.ply / 2)}.` : 'No single move decided it.';
  return {
    item: said(FOUND, `I have looked at your last game, against ${review.opponent}. ${words} Shall we look?`),
    choices: only(begins('Yes, show me', null, { kind: 'game', id: review.id, ply: move?.ply ?? 0 })),
  };
}

/** An account that nobody has played on yet. */
export const noGamesItem = (): AssistantItem => said(FOUND, 'There are no games there yet, so let us play the first one. Yours come here by themselves once you have played.');
export const PLAY_FIRST: Choices = only(begins('Play a game with me', 'Against Stockfish, and I go easy on you', { kind: 'play', opponent: 1 }));

// ---------- an account that could not be looked up ----------

export interface Sought {
  readonly site: PlayerSite;
  readonly username: string;
}

export const laterWords = ({ site, username }: Sought): string => `${SITE_NAME[site]} did not answer, so I look for ${username} again in a while. We can start without it.`;

/** The site answers now. The account becomes theirs only with a yes. */
export function isYours({ site, username }: Sought, facts: readonly string[]): { readonly words: string; readonly choices: Choices } {
  return {
    words: `${SITE_NAME[site]} answers again, and ${username} is there. ${facts.join('. ')}. Is that you?`,
    choices: only(begins('Yes, that is me', 'I read your newest games', { kind: 'account', site, username }), begins('No, that is somebody else', null, { kind: 'nothing' })),
  };
}
