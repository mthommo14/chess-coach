// What the page of lessons offers: the one thing to do next, what was left half way, what can be begun, and in which
// words. Pure.
import type { GameSummary, LessonLine, LessonSummary, NoteSummary, Path, PathDo, PathStep, ProgressReport, WalkSummary } from '@/api/types';

import { countWord, lowerFirst, plural, upperFirst } from '../../format';
import { colorName } from '../../store/model';
import { shortOpening } from '../../store/names';
import { suits, type PlayerRank } from '../encyclopedia/shelf';

type Due = ProgressReport['lessons']['due'][number];

const PLACES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** "The Alien Gambit" in the middle of a sentence. */
export const inSentence = (title: string) => title.replace(/^The (?=\S)/, 'the ');
/** A title as the end of a sentence. */
const ended = (words: string) => (/[.?!]$/.test(words) ? words : `${words}.`);

// ---------- a lesson that was left half way ----------

/** The one used last, unless it is over. The server has them in that order. */
export const leftHalfWay = (walks: readonly WalkSummary[]): WalkSummary | null => walks.find((walk) => walk.status !== 'done') ?? null;

/** How many of the parts of a lesson are done, in any order: the one count there is of them. */
const doneOf = (parts: WalkSummary['parts']) => parts.filter((one) => one.done).length;

/** "You stopped in the first of its three parts, the moves.", or by their number where they were not taken in order. */
export function whereStopped({ parts, part, step, steps, status }: Pick<WalkSummary, 'parts' | 'part' | 'step' | 'steps' | 'status'>): string {
  const at = parts.findIndex((one) => one.id === part);
  if (parts.length < 2 || at < 0) return steps > 1 ? `You stopped at step ${step} of ${steps}.` : 'You stopped at its first step.';
  const [done, name] = [doneOf(parts), lowerFirst(parts[at]!.name)];
  const did = status === 'part_done' ? 'You finished' : 'You stopped in';
  if (done > 0 && done !== (status === 'part_done' ? at + 1 : at)) return `${did} ${name}, and ${done} of its ${parts.length} parts ${done === 1 ? 'is' : 'are'} done.`;
  const which = parts.length === 2 ? `the ${PLACES[at]} of its two parts` : `the ${PLACES[at] ?? `${at + 1}th`} of its ${countWord(parts.length)} parts`;
  return `${did} ${which}, ${name}.`;
}

// ---------- the one thing to do next ----------

export type Lead = { readonly title: string; readonly about: string } & (
  | { readonly kind: 'walk'; readonly walk: WalkSummary }
  | { readonly kind: 'step'; readonly step: PathStep; readonly todo: PathDo }
  | { readonly kind: 'due'; readonly due: Due }
  | { readonly kind: 'none' }
);

export const stepNow = (path: Pick<Path, 'steps' | 'now'> | null): PathStep | null => path?.steps.find((step) => step.id === path.now) ?? null;

const minutes = (count: number) => `It takes about ${plural(count, 'minute')}.`;

/** What was left half way comes first, then the next step of the path, then lines that are due. */
export function leadOf({ walks, path, due }: { readonly walks: readonly WalkSummary[]; readonly path: Path | null; readonly due: readonly Due[] }): Lead {
  const walk = leftHalfWay(walks);
  if (walk) return { kind: 'walk', walk, title: `Carry on with ${ended(inSentence(walk.title))}`, about: whereStopped(walk) };
  const step = stepNow(path);
  const todo = step && nextOf(step);
  if (step && todo) return { kind: 'step', step, todo, title: `${step.state === 'shaky' ? 'Once more' : 'Next'}: ${ended(lowerFirst(inSentence(step.title)))}`, about: `${todo.kind === 'play' ? ended(todo.label) : (step.progress ?? step.why)} ${minutes(step.minutes)}` };
  const [first] = due;
  if (first) return { kind: 'due', due: first, title: due.length === 1 ? 'One line is due.' : `${plural(due.length, 'line')} are due.`, about: `You played ${inSentence(first.title)}, ${lowerFirst(first.name)}, some time ago. See whether you still know it.` };
  return { kind: 'none', title: path ? path.title : 'What would you like to learn?', about: path?.says ?? 'Pick something, or ask below.' };
}

// ---------- the steps of the path ----------

export const nextOf = ({ next, do: all }: Pick<PathStep, 'next' | 'do'>): PathDo | null => (next === null ? null : (all[next] ?? null));

const BEGIN = { walk: 'Start the lesson', puzzles: 'Start the puzzles', play: 'Play it', ask: 'Ask the coach' } as const;

/** What the button says that begins it. */
export function beginWords(todo: PathDo): string {
  if (todo.kind !== 'walk') return BEGIN[todo.kind];
  if (todo.start.step) return 'Try it without help';
  return todo.done ? 'Do the lesson again' : BEGIN.walk;
}

const KINDS = { walk: 'A lesson on the board', puzzles: 'A set of puzzles', play: 'A game against Stockfish', ask: 'With the coach' } as const;
export const todoKind = (todo: PathDo): string => (todo.kind === 'walk' && todo.start.step ? 'You play, and nobody tells you' : KINDS[todo.kind]);

/** Under a step of the path: where one stands with it, and how long it takes while that still matters. */
export function stepWords({ id, state, skipped, minutes: takes }: Pick<PathStep, 'id' | 'state' | 'skipped' | 'minutes'>, now: string | null): string {
  if (skipped) return 'Skipped';
  if (state === 'known') return 'Known';
  const word = id === now ? 'Next' : { going: 'Started', shaky: 'Once more', open: null }[state];
  return word ? `${word}, ${takes} min` : `${takes} min`;
}

/** Whether the path begins with the six pieces, one lesson after another. They stand in a row, and what follows as steps. */
export const beginsWithPieces = (path: Pick<Path, 'level'> | null): boolean => path?.level === 'new';

const teaches = (step: PathStep, note: string) => step.do.some((todo) => todo.kind === 'walk' && todo.start.note === note);

/** The steps, without those that stand in `row` above them already. */
export const stepsAfter = ({ steps }: Pick<Path, 'steps'>, row: readonly FirstLesson[]): readonly PathStep[] => steps.filter((step) => !row.some((one) => one.step === step.id));

export function howFar({ steps }: Pick<Path, 'steps'>): string | null {
  const known = steps.filter((step) => step.state === 'known').length;
  return known > 0 ? `${known} of ${steps.length} known` : null;
}

// ---------- from the very beginning ----------

const PIECES: Readonly<Record<string, 'P' | 'R' | 'B' | 'Q' | 'N' | 'K'>> = { pawn: 'P', rook: 'R', bishop: 'B', queen: 'Q', knight: 'N', king: 'K' };
const ABOUT: Readonly<Record<string, string>> = { 'first-steps/7-check-and-mate': 'How a game ends', 'first-steps/8-first-game': 'A whole game, with the coach beside you' };

export interface FirstLesson {
  readonly note: NoteSummary;
  /** The piece it is about. The last two are about the game. */
  readonly piece: (typeof PIECES)[string] | null;
  readonly name: string;
  readonly about: string;
  /** The step of the path it belongs to, when the path begins with these lessons. */
  readonly step: string | null;
  readonly done: boolean;
  readonly next: boolean;
}

/**
 * The first lessons in their order, and which of them comes next: the one that was left half way, or else the one the
 * path is at, so that the page never points at two things. Who has a path without them is pointed there once they have
 * begun with them.
 */
export function firstLessons(notes: readonly NoteSummary[], path: Path | null, walks: readonly WalkSummary[]): readonly FirstLesson[] {
  const isDone = (note: NoteSummary) => path?.taught.includes(note.id) ?? false;
  const steps = beginsWithPieces(path) ? path!.steps : null;
  const now = steps?.find((step) => step.id === path!.now);
  const at = steps ? notes.filter((note) => now && teaches(now, note.id)) : notes.some(isDone) ? notes : [];
  const left = leftHalfWay(walks);
  const next = notes.find((note) => note.id === left?.note) ?? (left && steps ? undefined : (at.find((note) => !isDone(note)) ?? (steps ? at.at(-1) : undefined)));
  return notes.map((note) => {
    const name = note.title.replace(/^The /, '');
    return {
      note,
      piece: PIECES[name.toLowerCase()] ?? null,
      name: upperFirst(name),
      about: ABOUT[note.id] ?? note.about,
      step: steps?.find((step) => teaches(step, note.id))?.id ?? null,
      done: isDone(note),
      next: note === next,
    };
  });
}

// ---------- openings, endings and ideas ----------

export type Shelf = 'openings' | 'endgames' | 'ideas';

/** Where a lesson belongs. One of the first lessons has its own place. */
export function shelfOf({ opening, note }: Pick<WalkSummary, 'opening' | 'note'>): Shelf | null {
  if (opening || note?.startsWith('openings/')) return 'openings';
  if (note?.startsWith('first-steps/')) return null;
  return note?.startsWith('endgames/') ? 'endgames' : 'ideas';
}

/** Each lesson once, where it was used last. One that was begun again counts as begun. */
export function walksOn(shelf: Shelf, walks: readonly WalkSummary[]): readonly WalkSummary[] {
  const seen = new Set<string>();
  return walks.filter((walk) => {
    const key = walk.opening?.name ?? walk.note ?? walk.id;
    return shelfOf(walk) === shelf && !seen.has(key) && seen.add(key);
  });
}

/** "The lesson, White, 1 of 3 parts done" and "Started" */
export function walkWords({ side, parts, status }: WalkSummary): { readonly detail: string; readonly end?: string } {
  const what = `The lesson, ${colorName(side)}`;
  if (status === 'done') return { detail: what, end: 'Done' };
  const done = doneOf(parts);
  return { detail: done > 0 ? `${what}, ${done} of ${parts.length} parts done` : what, end: 'Started' };
}

/** "From memory, White, 2 of 5 lines played" and "Due" */
export function lessonWords({ id, side, line_count: lines, drilled_lines: drilled }: LessonSummary, due: readonly Due[]): { readonly detail: string; readonly end?: string } {
  return { detail: `From memory, ${colorName(side)}, ${drilled} of ${plural(lines, 'line')} played`, end: due.some((line) => line.lesson_id === id) ? 'Due' : undefined };
}

/** Each lesson with the lines of the same opening right behind it, and then the lines that have no lesson. */
export function inPairs(walks: readonly WalkSummary[], lessons: readonly LessonSummary[]): readonly (WalkSummary | LessonSummary)[] {
  const linesOf = ({ opening, side }: WalkSummary) => lessons.filter((lesson) => lesson.opening.name === opening?.name && lesson.side === side);
  const paired = new Set(walks.flatMap(linesOf));
  return [...walks.flatMap((walk) => [walk, ...linesOf(walk)]), ...lessons.filter((lesson) => !paired.has(lesson))];
}

/** Each name is worked out once: as Lessons opens every note is held against every one of the last games. */
function byName<T extends object | string>(rule: (name: string) => T): (name: string) => T {
  const known = new Map<string, T>();
  return (name) => {
    const found = known.get(name) ?? rule(name);
    known.set(name, found);
    return found;
  };
}
/** "The Petrov, or Russian Defence" and "Petrov's Defense" are the same. */
const plain = byName((name) => shortOpening(name.replace(/^The /, '').replace(/, or .*$/, '').replace(/Defence/g, 'Defense')).replace(/'s (?:Opening|Defense)$/, '').toLowerCase());
/** The opening of a game and the lines of it that it went into. */
const partsOf = byName((opening) => opening.split(': ').map(plain));

/** A name that other openings have for a line of theirs too, with the one that a note means by it. */
const MEANT: Readonly<Record<string, string>> = { berlin: 'ruy lopez' };

/** Those of these games in which the player had the opening a note is about. */
export function gamesWith<T extends Pick<GameSummary, 'opening'>>(title: string, games: readonly T[]): readonly T[] {
  const name = plain(title);
  return games.filter(({ opening }) => {
    const parts = opening ? partsOf(opening) : [];
    return parts.includes(name) && (MEANT[name] ?? parts[0]) === parts[0];
  });
}
export const metIn = (title: string, games: readonly Pick<GameSummary, 'opening'>[]): number => gamesWith(title, games).length;

export interface Offer {
  readonly note: NoteSummary;
  readonly detail: string;
}

/** Once can be chance. */
const HABIT = 2;

/** What the path teaches, in its order: the ids of notes, and openings by their name. */
const taughtBy = (path: Pick<Path, 'steps'> | null): readonly string[] =>
  (path?.steps ?? []).flatMap((step) => [...step.do.flatMap((todo) => (todo.kind === 'walk' ? [todo.start.note, todo.start.opening && plain(todo.start.opening.split(': ').at(-1)!)] : [])), ...step.notes.map((note) => note.id)]).filter((one) => one != null);

/**
 * Something new to learn from these notes: what the player keeps meeting in their games first, then what their path
 * leads to, then what suits how well they play. Never what they have begun, or what has nothing to show on a board.
 */
export function offersFrom(notes: readonly NoteSummary[], { rank, walks, path = null, lessons = [], games = [], most = 3 }: {
  readonly rank: PlayerRank;
  readonly walks: readonly WalkSummary[];
  readonly path?: Pick<Path, 'steps'> | null;
  readonly lessons?: readonly LessonSummary[];
  readonly games?: readonly Pick<GameSummary, 'opening'>[];
  readonly most?: number;
}): readonly Offer[] {
  const begun = new Set(walks.map((walk) => walk.note));
  const mine = new Set(lessons.map((lesson) => plain(lesson.opening.name.split(': ').at(-1)!)));
  const fit = notes.filter((note) => note.has_board && !begun.has(note.id) && !mine.has(plain(note.title)));
  const met = fit.map((note) => ({ note, games: metIn(note.title, games) })).filter((one) => one.games >= HABIT).sort((a, b) => b.games - a.games);
  const known = new Set(met.map((one) => one.note));
  const taught = taughtBy(path);
  const placed = (note: NoteSummary) => {
    const at = taught.findIndex((one) => one === note.id || one === plain(note.title));
    return { note, place: at < 0 ? taught.length : at };
  };
  const others = fit.filter((note) => !known.has(note) && note.level !== 'everyone').map(placed).sort((a, b) => a.place - b.place || suits(a.note.level, rank) - suits(b.note.level, rank));
  return [...met.map(({ note, games: count }) => ({ note, detail: `In ${count} of your last ${games.length} games` })), ...others.map(({ note }) => ({ note, detail: note.about }))].slice(0, most);
}

// ---------- the lines of one lesson ----------

/** What is known about a line, in one or two words. */
export function lineWord({ id, drills, last_mistakes: slips }: Pick<LessonLine, 'id' | 'drills' | 'last_mistakes'>, due: readonly Due[]): string {
  if (due.some((line) => line.line_id === id)) return 'Due';
  if (drills === 0) return 'New';
  return slips ? plural(slips, 'slip') : 'Known';
}

/** The line to play from memory next: one that is due, then a new one, then the one with the most slips. Null when all are known. */
export function lineToDrill<T extends Pick<LessonLine, 'id' | 'drills' | 'last_mistakes'>>(lines: readonly T[], due: readonly Due[]): T | null {
  const slips = (line: T) => line.last_mistakes ?? 0;
  return (
    lines.find((line) => due.some((one) => one.line_id === line.id)) ??
    lines.find((line) => line.drills === 0) ??
    [...lines].filter((line) => slips(line) > 0).sort((a, b) => slips(b) - slips(a))[0] ??
    null
  );
}
