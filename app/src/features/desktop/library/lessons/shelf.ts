// What the page of lessons offers: the one thing to do next, what was left half way, what can be begun, and in which
// words. Pure.
import type { GameSummary, LessonLine, LessonSummary, NoteSummary, Path, PathDo, PathStep, ProgressReport, WalkSummary } from '@/api/types';

import { plural } from '../../format';
import { colorName } from '../../store/model';
import { shortOpening } from '../../store/names';
import { suits, type PlayerRank } from '../encyclopedia/shelf';

type Due = ProgressReport['lessons']['due'][number];

const COUNTS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const PLACES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** "The Alien Gambit" in the middle of a sentence. */
export const inSentence = (title: string) => title.replace(/^The (?=\S)/, 'the ');
/** A title as the end of a sentence. */
const ended = (words: string) => (/[.?!]$/.test(words) ? words : `${words}.`);
const lowerFirst = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

// ---------- a lesson that was left half way ----------

/** The one used last, unless it is over. The server has them in that order. */
export const leftHalfWay = (walks: readonly WalkSummary[]): WalkSummary | null => walks.find((walk) => walk.status !== 'done') ?? null;

/** "You stopped in the first of its three parts, the moves." */
export function whereStopped({ parts, part, step, steps, status }: Pick<WalkSummary, 'parts' | 'part' | 'step' | 'steps' | 'status'>): string {
  const at = parts.findIndex((one) => one.id === part);
  if (parts.length < 2 || at < 0) return steps > 1 ? `You stopped at step ${step} of ${steps}.` : 'You stopped at its first step.';
  const which = parts.length === 2 ? `the ${PLACES[at]} of its two parts` : `the ${PLACES[at] ?? `${at + 1}th`} of its ${COUNTS[parts.length] ?? parts.length} parts`;
  return `${status === 'part_done' ? 'You finished' : 'You stopped in'} ${which}, ${lowerFirst(parts[at]!.name)}.`;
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
  if (step && todo) return { kind: 'step', step, todo, title: `${step.state === 'shaky' ? 'Once more' : 'Next'}: ${ended(lowerFirst(inSentence(step.title)))}`, about: `${step.progress ?? step.why} ${minutes(step.minutes)}` };
  const [first] = due;
  if (first) return { kind: 'due', due: first, title: due.length === 1 ? 'One line is due.' : `${plural(due.length, 'line')} are due.`, about: `You played ${inSentence(first.title)}, ${lowerFirst(first.name)}, some time ago. See whether you still know it.` };
  return { kind: 'none', title: path ? path.title : 'What would you like to learn?', about: path?.says ?? 'Pick something, or ask below.' };
}

// ---------- the steps of the path ----------

export const nextOf = ({ next, do: all }: Pick<PathStep, 'next' | 'do'>): PathDo | null => (next === null ? null : (all[next] ?? null));

const BEGIN = { walk: 'Start the lesson', puzzles: 'Start the puzzles', play: 'Play it', ask: 'Ask the coach' } as const;

/** What the button says that begins it. */
export const beginWords = (todo: PathDo): string => (todo.kind === 'walk' && todo.start.step ? 'Try it without help' : BEGIN[todo.kind]);

/** What it is called where the lessons are listed: "The lesson: Forks" is "Forks". */
export const todoTitle = ({ label }: Pick<PathDo, 'label'>) => label.replace(/^The lesson: /, '');

const KINDS = { walk: 'A lesson on the board', puzzles: 'A set of puzzles', play: 'A game against Stockfish', ask: 'With the coach' } as const;
export const todoKind = (todo: PathDo): string => (todo.kind === 'walk' && todo.start.step ? 'You play, and nobody tells you' : KINDS[todo.kind]);

/** The word at the right of a step. */
export function stepWord(step: Pick<PathStep, 'id' | 'state' | 'skipped'>, now: string | null): string | undefined {
  if (step.skipped) return 'Skipped';
  if (step.id === now) return 'Next';
  return { known: 'Known', going: 'Started', shaky: 'Once more', open: undefined }[step.state];
}

const SHORT = 4;

/** A few steps from the one to do next, or all of them. */
export function stepsShown({ steps, now }: Pick<Path, 'steps' | 'now'>, all: boolean): readonly PathStep[] {
  if (all || steps.length <= SHORT + 1) return steps;
  const from = Math.max(0, steps.findIndex((step) => step.id === now));
  return steps.slice(Math.min(from, steps.length - SHORT), Math.min(from, steps.length - SHORT) + SHORT);
}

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
  readonly state: 'done' | 'next' | 'later';
}

/** The first lessons in their order, and which of them comes next. */
export function firstLessons(notes: readonly NoteSummary[], walks: readonly WalkSummary[]): readonly FirstLesson[] {
  const done = new Set(walks.filter((walk) => walk.status === 'done').map((walk) => walk.note));
  const next = notes.find((note) => !done.has(note.id))?.id;
  return notes.map((note) => {
    const name = note.title.replace(/^The /, '');
    return { note, piece: PIECES[name.toLowerCase()] ?? null, name: name.charAt(0).toUpperCase() + name.slice(1), about: ABOUT[note.id] ?? note.about, state: done.has(note.id) ? 'done' : note.id === next ? 'next' : 'later' };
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

/** "White, part 1 of 3" and "Started" */
export function walkWords({ side, parts, part, status }: WalkSummary): { readonly detail: string; readonly end?: string } {
  if (status === 'done') return { detail: colorName(side), end: 'Done' };
  const at = parts.findIndex((one) => one.id === part) + 1;
  return { detail: parts.length > 1 && at > 0 ? `${colorName(side)}, part ${at} of ${parts.length}` : colorName(side), end: 'Started' };
}

/** "White, 2 of 5 lines practised" and "Due" */
export function lessonWords({ id, side, line_count: lines, drilled_lines: drilled }: LessonSummary, due: readonly Due[]): { readonly detail: string; readonly end?: string } {
  return { detail: `${colorName(side)}, ${drilled} of ${plural(lines, 'line')} practised`, end: due.some((line) => line.lesson_id === id) ? 'Due' : undefined };
}

const plain = (name: string) => shortOpening(name.replace(/^The /, '').replace(/, or .*$/, '').replace(/Defence/g, 'Defense')).toLowerCase();

/** In how many of these games the player had the opening a note is about. */
export function metIn(title: string, games: readonly Pick<GameSummary, 'opening'>[]): number {
  const name = plain(title);
  return games.filter(({ opening }) => opening !== null && opening.split(': ').some((part) => plain(part) === name)).length;
}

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
  const place = (note: NoteSummary) => {
    const at = taught.findIndex((one) => one === note.id || one === plain(note.title));
    return at < 0 ? taught.length : at;
  };
  const others = fit.filter((note) => !known.has(note) && note.level !== 'everyone').sort((a, b) => place(a) - place(b) || suits(a.level, rank) - suits(b.level, rank));
  return [...met.map(({ note, games: count }) => ({ note, detail: `In ${count} of your last ${games.length} games` })), ...others.map((note) => ({ note, detail: note.about }))].slice(0, most);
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
