// What a new thread begins with: one true sentence about where this player stopped, with one press to go on, then what else
// is open, and a few things that are worth doing today. Each of those is there because of a fact: a lesson left half way, a
// game nobody has looked at, puzzles that are due, the next step on the path, today's brilliant move. Pure.
import type { BrilliantPage, GameOutcome, GameSummary, Path, PathDo, Strength, TrainingSetRequest, WalkSummary } from '@/api/types';

import { countWord, dayText, firstSentences, plural } from '../format';
import { START_FEN, type Workspace } from '../store/model';
import type { ThreadColor } from '../threads';
import type { Stopped } from './stopped';

/** Undefined while it is not known yet, and null when there is none. */
export type Maybe<T> = T | null | undefined;

/** What pressing one of them does. */
export type Begin =
  | { readonly kind: 'thread'; readonly id: string }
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
  /** Null for what has no thread yet: it gets the colour of the one it is begun in. */
  readonly color: ThreadColor | null;
  /** What the first of them says over the others, and what its button is called. */
  readonly lead: string;
  readonly says: string;
  readonly act: string;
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

/** What there is a thread about already. */
export interface Seen {
  readonly games: ReadonlySet<string>;
  readonly walks: ReadonlySet<string>;
}

/** So many of them, and a game against Stockfish after them. */
const MOST = 3;
/** So many besides the one that was used last. */
const MOST_OPEN = 2;
/** One sitting. The others are still due tomorrow. */
const MOST_PUZZLES = 10;

/** "the Alien Gambit", in the middle of a sentence. */
const called = (title: string) => title.replace(/^The /, 'the ');

function halfWay(walks: readonly WalkSummary[], seen: Seen): Way | null {
  const walk = walks.find(({ id, status }) => status !== 'done' && !seen.walks.has(id));
  if (!walk) return null;
  const { id, title, parts, side, board } = walk;
  const at = parts.findIndex((part) => part.id === walk.part);
  const detail = at !== -1 && parts.length > 1 ? `Part ${at + 1} of ${parts.length}, ${parts[at]!.name}` : 'From where we stopped';
  return {
    title: `Carry on with ${called(title)}`,
    detail,
    fen: board?.fen ?? START_FEN,
    flip: side === 'black',
    color: null,
    lead: 'We are in the middle of a lesson',
    says: `${title}. ${detail}.`,
    act: 'Go on',
    begin: { kind: 'walk', id, title },
  };
}

const MY_GAME: Readonly<Record<GameOutcome, string>> = { won: 'You beat', lost: 'You lost to', drew: 'You drew with' };

/** "today", "yesterday" or "on 21 December". */
function when(iso: string, now: Date): string {
  const day = dayText(iso, now);
  return /^\d/.test(day) ? `on ${day}` : day.toLowerCase();
}

/** The last game of the player's own that Stockfish has looked at, unless there is a thread about it. */
function lastGame(games: readonly GameSummary[], seen: Seen, now: Date): Way | null {
  const game = games.find(({ analysed, yours }) => analysed && yours);
  if (!game || seen.games.has(game.id)) return null;
  const { outcome, opponent, ended_at, opening, verdict, board, color } = game;
  const says = `${MY_GAME[outcome]} ${opponent} ${when(ended_at, now)}`;
  const why = verdict ? firstSentences(verdict, 1) : null;
  return {
    title: says,
    detail: why ?? opening?.split(':')[0] ?? 'Nobody has gone through it yet',
    fen: board?.fen ?? START_FEN,
    flip: color === 'black',
    color: null,
    lead: says,
    says: why ?? 'Nobody has gone through it yet.',
    act: 'Go through it',
    begin: { kind: 'game', game },
  };
}

function comingBack(due: number): Way | null {
  if (due === 0) return null;
  const count = Math.min(due, MOST_PUZZLES);
  const many = countWord(due);
  const lead = due === 1 ? 'One puzzle comes back today' : `${many[0]!.toUpperCase()}${many.slice(1)} puzzles come back today`;
  const went = due === 1 ? 'It' : 'They';
  return {
    title: lead,
    detail: due > count ? `The first ${count} of them now` : `${went} went wrong before`,
    fen: null,
    flip: false,
    color: null,
    lead,
    says: `${went} went wrong before, and now is the time to see whether ${due === 1 ? 'it stays' : 'they stay'}.`,
    act: due > count ? `Solve ${plural(count, 'puzzle')}` : due === 1 ? 'Solve it' : 'Solve them',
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
    color: null,
    lead: step.title,
    says: step.why,
    act: 'Begin',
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
    color: null,
    lead: 'There is a brilliant move to find today',
    says: 'Give something up, and win by it.',
    act: 'Find it',
    begin: { kind: 'today' },
  };
}

const stockfish = (level: number | null): Way => ({
  title: 'Play against Stockfish',
  detail: level === null ? 'Gentle at first, or as strong as you like' : 'Near your level, or as strong as you like',
  fen: START_FEN,
  flip: false,
  color: null,
  lead: 'The board is yours',
  says: 'Move a piece, or ask me anything.',
  act: 'Play against Stockfish',
  begin: { kind: 'play' },
});

/** A lesson of another device can be gone on with here. A game that was talked about there has been looked at. */
export function seenIn({ threads, known }: Pick<Workspace, 'threads' | 'known'>): Seen {
  const here = (kind: 'game' | 'walk') => threads.flatMap(({ boards }) => boards.flatMap(({ subject }) => (subject.kind === kind ? [subject.id] : [])));
  const there = known.flatMap(({ about }) => (about?.kind === 'game' ? [about.id] : []));
  return { games: new Set([...here('game'), ...there]), walks: new Set(here('walk')) };
}

const from = <T>(fact: Maybe<T>, way: (known: T) => Way | null): Maybe<Way> => (fact === undefined ? undefined : fact === null ? null : way(fact));

/**
 * What is worth doing: at most three that a fact speaks for, the most pressing first, and a game against Stockfish.
 * Undefined is one whose place is not certain yet: it waits until everything before it is known, so that nothing moves
 * afterwards.
 */
export function waysOf({ walks, games, due, path, today, strength }: Facts, seen: Seen, now: Date = new Date()): readonly (Way | undefined)[] {
  const found = [from(walks, (all) => halfWay(all, seen)), from(games, (all) => lastGame(all, seen, now)), from(due, comingBack), from(path, nextStep), from(today, brilliantMove)];
  const best = found.filter((way) => way !== null).slice(0, MOST);
  const game = strength === undefined ? undefined : stockfish(strength?.level ?? null);
  // Whoever has done nothing yet learns most from moving a piece.
  const ways = walks?.length === 0 && games?.length === 0 && due === 0 ? [game, ...best] : [...best, game];
  const waits = ways.indexOf(undefined);
  return waits === -1 ? ways : ways.map((way, index) => (index < waits ? way : undefined));
}

const goingOn = ({ thread, ...stopped }: Stopped): Way => ({ ...stopped, act: 'Go on', begin: { kind: 'thread', id: thread } });

export interface Opening {
  /** What the page leads with. Undefined while it is not known. */
  readonly first: Way | undefined;
  readonly open: readonly Way[];
  readonly today: readonly (Way | undefined)[];
}

/** The page: what was used last, or else the most pressing of `ways`, and the others under it. */
export function openingOf(stopped: readonly Stopped[], ways: readonly (Way | undefined)[]): Opening {
  const [last, ...others] = stopped.map(goingOn);
  return last ? { first: last, open: others.slice(0, MOST_OPEN), today: ways } : { first: ways[0], open: [], today: ways.slice(1) };
}
