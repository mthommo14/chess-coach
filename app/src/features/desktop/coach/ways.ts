// What a new thread begins with: one true sentence about this player today, and a few things that start with one press.
// Each is there because of a fact: a lesson left half way, a game nobody has looked at, puzzles that are due, the next
// step on the path, today's brilliant move. Pure.
import type { BrilliantPage, GameOutcome, GameSummary, Path, PathDo, Strength, TrainingSetRequest, WalkSummary } from '@/api/types';

import { dayText, firstSentences, outcomeText, plural } from '../format';
import { START_FEN, type Workspace } from '../store/model';

/** Undefined while it is not known yet, and null when there is none. */
export type Maybe<T> = T | null | undefined;

/** What pressing one of them does. */
export type Begin =
  | { readonly kind: 'walk'; readonly id: string; readonly title: string }
  | { readonly kind: 'game'; readonly game: GameSummary }
  | { readonly kind: 'puzzles'; readonly request: TrainingSetRequest }
  | { readonly kind: 'path'; readonly what: PathDo }
  | { readonly kind: 'today' }
  | { readonly kind: 'play' };

export interface Way {
  readonly title: string;
  readonly detail: string;
  /** Null when it is about more than one position. */
  readonly fen: string | null;
  readonly flip: boolean;
  /** Why it is offered. The first one's is the sentence over all of them. */
  readonly says: string;
  readonly begin: Begin;
}

/** What the server has told so far. */
export interface Facts {
  readonly walks: Maybe<readonly WalkSummary[]>;
  readonly games: Maybe<readonly GameSummary[]>;
  /** How many puzzles are due to come back. */
  readonly due: Maybe<number>;
  readonly path: Maybe<Path>;
  readonly today: Maybe<NonNullable<BrilliantPage['today']>>;
  readonly strength: Maybe<Strength>;
}

/** So many of them, and a game against Stockfish after them. */
const MOST = 3;
/** One sitting. The others are still due tomorrow. */
const MOST_PUZZLES = 10;

/** "the Alien Gambit", in the middle of a sentence. */
const called = (title: string) => title.replace(/^The /, 'the ');

function halfWay(walks: readonly WalkSummary[]): Way | null {
  const walk = walks.find(({ status }) => status !== 'done');
  if (!walk) return null;
  const { id, title, parts, side, board } = walk;
  const at = parts.findIndex((part) => part.id === walk.part);
  return {
    title: `Carry on with ${called(title)}`,
    detail: at !== -1 && parts.length > 1 ? `Part ${at + 1} of ${parts.length}, ${parts[at]!.name}` : 'From where we stopped',
    fen: board?.fen ?? START_FEN,
    flip: side === 'black',
    says: `We stopped in the middle of ${called(title)}.`,
    begin: { kind: 'walk', id, title },
  };
}

const MY_GAME: Readonly<Record<GameOutcome, string>> = { won: 'my win against', lost: 'my loss to', drew: 'my draw with' };

/** "today", "yesterday" or "on 21 December". */
function when(iso: string, now: Date): string {
  const day = dayText(iso, now);
  return /^\d/.test(day) ? `on ${day}` : day.toLowerCase();
}

/** The last game that Stockfish has looked at, unless there is a thread about it. */
function lastGame(games: readonly GameSummary[], seen: ReadonlySet<string>, now: Date): Way | null {
  const game = games.find(({ analysed }) => analysed);
  if (!game || seen.has(game.id)) return null;
  const { outcome, opponent, ended_at, opening, verdict, board, color } = game;
  const came = outcomeText(outcome, opponent);
  return {
    title: `Go through ${MY_GAME[outcome]} ${opponent}`,
    detail: [dayText(ended_at, now), opening?.split(':')[0]].filter(Boolean).join(', '),
    fen: board?.fen ?? START_FEN,
    flip: color === 'black',
    says: [`You ${came[0]!.toLowerCase()}${came.slice(1)} ${when(ended_at, now)}.`, verdict && firstSentences(verdict, 1)].filter(Boolean).join(' '),
    begin: { kind: 'game', game },
  };
}

function comingBack(due: number): Way | null {
  if (due === 0) return null;
  const count = Math.min(due, MOST_PUZZLES);
  return {
    title: due === 1 ? 'The puzzle that comes back today' : `The ${due} puzzles that come back today`,
    detail: due > count ? `The first ${count} of them now` : `${due === 1 ? 'It' : 'They'} went wrong before`,
    fen: null,
    flip: false,
    says: `${plural(due, 'puzzle')} that went wrong before ${due === 1 ? 'comes' : 'come'} back today.`,
    begin: { kind: 'puzzles', request: { count, again: true } },
  };
}

function nextStep({ now, steps }: Path): Way | null {
  const step = steps.find(({ id }) => id === now);
  const what = step && step.next !== null ? step.do[step.next] : undefined;
  if (!step || !what) return null;
  return {
    title: step.title,
    detail: what.label,
    fen: step.board?.fen ?? null,
    flip: step.board?.orientation === 'black',
    says: step.why,
    begin: { kind: 'path', what },
  };
}

function brilliantMove({ result, fen, orientation }: NonNullable<BrilliantPage['today']>): Way | null {
  if (result !== null) return null;
  return {
    title: "Today's brilliant move",
    detail: 'Give something up, and win by it',
    fen,
    flip: orientation === 'black',
    says: 'There is a brilliant move to find today.',
    begin: { kind: 'today' },
  };
}

const stockfish = (level: number | null): Way => ({
  title: 'Play against Stockfish',
  detail: level === null ? 'Gentle at first, or as strong as you like' : 'Near your level, or as strong as you like',
  fen: START_FEN,
  flip: false,
  says: 'Ask me anything, or move a piece.',
  begin: { kind: 'play' },
});

/** Games that have a thread already, here or on another device. */
export const seenGames = ({ threads, known }: Pick<Workspace, 'threads' | 'known'>): ReadonlySet<string> =>
  new Set([
    ...threads.flatMap(({ boards }) => boards.flatMap(({ subject }) => (subject.kind === 'game' ? [subject.id] : []))),
    ...known.flatMap(({ about }) => (about?.kind === 'game' ? [about.id] : [])),
  ]);

const from = <T>(fact: Maybe<T>, way: (known: T) => Way | null): Maybe<Way> => (fact === undefined ? undefined : fact === null ? null : way(fact));

/**
 * The ways to begin: at most three that a fact speaks for, the most pressing first, and a game against Stockfish. Undefined
 * is one whose place is not certain yet: it waits until everything before it is known, so that nothing moves afterwards.
 */
export function waysOf({ walks, games, due, path, today, strength }: Facts, seen: ReadonlySet<string>, now: Date = new Date()): readonly (Way | undefined)[] {
  const found = [from(walks, halfWay), from(games, (all) => lastGame(all, seen, now)), from(due, comingBack), from(path, nextStep), from(today, brilliantMove)];
  const ways = [...found.filter((way) => way !== null).slice(0, MOST), strength === undefined ? undefined : stockfish(strength?.level ?? null)];
  const waits = ways.indexOf(undefined);
  return waits === -1 ? ways : ways.map((way, index) => (index < waits ? way : undefined));
}
