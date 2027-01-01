// What the page of puzzles says and offers, from what the server knows of this player. Pure. Nothing here may tell the
// answer of a puzzle that is still to be solved: a missed move is named by its game, never by the move.
import type { BrilliantKind, BrilliantPage, LevelName, ProgressMistake, ProgressReport, Puzzle, PuzzleSetSummary, PuzzleStart, PuzzleStarts, TrainingOptions, TrainingSetRequest } from '@/api/types';
import type { LocalResult } from '@/features/puzzle/setProgress';

import { colorName } from '../../store/model';
import { THEMES } from '../../themes';

export const LEVELS: readonly { readonly level: LevelName; readonly title: string }[] = [
  { level: 'new', title: 'New to it' },
  { level: 'beginner', title: 'Beginner' },
  { level: 'club', title: 'Club level' },
  { level: 'strong', title: 'Strong' },
  { level: 'master', title: 'Master' },
];

export const levelTitle = (level: LevelName): string => LEVELS.find((one) => one.level === level)!.title;

/** The next easier level, or null for the easiest. */
export const levelBelow = (level: LevelName): LevelName | null => LEVELS[LEVELS.findIndex((one) => one.level === level) - 1]?.level ?? null;

// ---------- what a set is made of ----------

/** How many puzzles a set has where nobody has said. */
export const USUAL = 10;

/** Against one kind of mistake: positions from the player's own games, and puzzles that have the same in them. */
export const mistakeSet = (pattern: string): TrainingSetRequest => ({ count: USUAL, pattern, source: 'mix' });

// ---------- the lead ----------

/** The set to go on with: one that is begun, then one with positions from the player's own games, then the newest. */
export function setAtHand(sets: readonly PuzzleSetSummary[]): PuzzleSetSummary | null {
  const open = sets.filter(({ count, attempted, endless }) => !endless && count > 1 && attempted < count);
  return open.find(({ attempted }) => attempted > 0) ?? open.find(({ mine }) => (mine ?? 0) > 0) ?? open[0] ?? null;
}

export interface Lead {
  readonly lead: string;
  readonly about: string;
}

/** Of the set that lies there: how far it is, and what it is made of. */
export const setLead = ({ title, rationale }: Pick<PuzzleSetSummary, 'title' | 'rationale'>, count: number, done: number, first: number): Lead => ({
  lead: done === 0 ? `${count} puzzles are waiting for you.` : `${done} of ${count} done, ${first === done ? (done === 1 ? 'and right the first time' : 'all right the first time') : `${first === 0 ? 'none' : first} right the first time`}.`,
  about: rationale ? `${title}. ${rationale}` : title,
});

/** Without one it is a true sentence about today: the brilliant move of the day, then what is due, then a question. */
export function leadOf({ today }: Pick<BrilliantPage, 'today'>, { due }: Pick<TrainingOptions['again'], 'due'>): Lead {
  if (today) {
    const rated = today.rating === null ? '' : ` Rated ${today.rating}.`;
    if (today.set_id === null) return { lead: `${colorName(today.orientation)} gives something away here, and it works.`, about: `Today’s brilliant move, from a real game.${rated}` };
    if (today.result === 'solved') return { lead: 'You found today’s brilliant move.', about: 'There is another one tomorrow, and as many as you like now.' };
    if (today.result === 'good') return { lead: 'You found a good move, and not yet the brilliant one.', about: 'There is another one tomorrow, and as many as you like now.' };
    if (today.result === null) return { lead: 'Today’s brilliant move is still open.', about: `It is from a real game.${rated}` };
    return { lead: 'Today’s brilliant move got away.', about: 'It comes back until you know it. There are others now.' };
  }
  if (due > 0) return { lead: due === 1 ? 'A puzzle is waiting to come back.' : `${due} puzzles are waiting to come back.`, about: againWords(due) };
  return { lead: 'What do you want to practise?', about: 'Pick something here, or say it in your own words.' };
}

export const againWords = (due: number): string => (due === 1 ? 'It went wrong last time. See whether you have it now.' : 'They went wrong last time. See whether you have them now.');

// ---------- the puzzles of a set ----------

/** What came of a puzzle, as its board shows it. One that was skipped has no mark. */
export const cameOf = (result: LocalResult | undefined): 'right' | 'good' | 'wrong' | undefined =>
  !result || result.result === 'skipped' ? undefined : result.result === 'good' ? 'good' : result.result === 'solved' && result.firstTry ? 'right' : 'wrong';
const CAME = { right: 'You found it the first time.', good: 'You found a good move, and there is a better one.', wrong: 'It did not work out the first time.' } as const;

/** What a puzzle is called under its board: the game it comes from, or how hard it is. */
export const puzzleName = ({ game, rating }: Pick<Puzzle, 'game' | 'rating'>, index: number): string => (game ? `Against ${game.opponent}` : rating === null ? `Puzzle ${index + 1}` : `Rated ${rating}`);

export function puzzleWords({ game, rating }: Pick<Puzzle, 'game' | 'rating'>, index: number, count: number, result: LocalResult | undefined): string {
  const which = `Number ${index + 1} of ${count}.`;
  const came = cameOf(result);
  if (came) return `${which} ${CAME[came]}`;
  const from = game ? ` From your game against ${game.opponent}, move ${game.move_no}.` : rating === null ? '' : ` Rated ${rating}.`;
  return which + from + (result ? ' You skipped it.' : '');
}

/** Which of a long set to show: the ten with the one at hand among them. */
export function tenAround(count: number, at: number): readonly [from: number, to: number] {
  const from = Math.floor(Math.min(at, count - 1) / 10) * 10;
  return [from, Math.min(count, from + 10)];
}

// ---------- what there is to practise ----------

export interface Idea {
  readonly id: string;
  readonly title: string;
  readonly start: PuzzleStart;
}

const isPromotion = ({ kind }: { readonly kind: BrilliantKind }) => Number(kind === 'underpromotion');

/** The kinds of brilliant move that have a puzzle at this level: the sacrifices, and then the one that is not. */
export const kindsOf = ({ kinds }: Pick<BrilliantPage, 'kinds'>, starts: PuzzleStarts): readonly (Idea & { readonly kind: BrilliantKind; readonly meaning: string })[] =>
  [...kinds].sort((a, b) => isPromotion(a) - isPromotion(b)).flatMap(({ kind, title, meaning }) => {
    const start = starts.kinds[kind];
    return start ? [{ id: `kind:${kind}`, kind, title, meaning, start }] : [];
  });

/** The motifs, with how many of each were solved the first time they were tried. */
export const ideasOf = (starts: PuzzleStarts, rates: ProgressReport['puzzles']['themes']): readonly (Idea & { readonly theme: string; readonly about: string; readonly note: string | null; readonly end: string | null })[] =>
  THEMES.flatMap(({ theme, title, about, note = null }) => {
    const start = starts.themes[theme];
    const rate = rates.find((one) => one.theme === theme);
    return start ? [{ id: `theme:${theme}`, theme, title, about, note, start, end: rate && rate.tried > 0 ? `${rate.first_try} of ${rate.tried} right` : null }] : [];
  });

/** The brilliant moves the player missed: as many as the set that opens has. */
export function missedWords({ missed, to_solve: { count, first } }: Pick<BrilliantPage['mine'], 'missed' | 'to_solve'>): { readonly title: string; readonly detail: string } {
  const from = missed.moves.find(({ puzzle_id }) => puzzle_id === first?.puzzle_id)?.game.opponent;
  const which = count === 1 ? 'It' : 'The first one';
  return { title: `${count} brilliant ${count === 1 ? 'move' : 'moves'} you missed`, detail: from ? `${which} is from your game against ${from}` : 'Find them now' };
}

/** "30 times in 20 games" */
export const howOften = ({ count, games }: Pick<ProgressMistake, 'count' | 'games'>): string => `${count === 1 ? 'Once' : count === 2 ? 'Twice' : `${count} times`} in ${games === 1 ? 'one game' : `${games} games`}`;

// ---------- the player's sets ----------

/** "3 of 10 done", "7 the first time, a good move in 1 more, 10 in all", "12 done", or how many there are. */
export function setWords({ count, attempted, solved_first_try: first, good = 0, endless }: Pick<PuzzleSetSummary, 'count' | 'attempted' | 'solved_first_try' | 'good' | 'endless'>): string {
  if (endless) return attempted > 0 ? `${attempted} done, no end` : 'No end';
  if (attempted === 0) return count === 1 ? '1 puzzle' : `${count} puzzles`;
  if (attempted < count) return `${attempted} of ${count} done`;
  if (count === 1) return first === 1 ? 'Solved the first time' : good === 1 ? 'Ended with a good move' : 'Done';
  if (good === count) return 'A good move in all of them';
  if (good > 0) return `${first} the first time, a good move in ${good} more, ${count} in all`;
  return `${first} of ${count} the first time`;
}

/** What pressing it does. */
export const setAct = ({ count, attempted, endless }: Pick<PuzzleSetSummary, 'count' | 'attempted' | 'endless'>): string => (attempted === 0 ? 'Begin' : endless || attempted < count ? 'Go on' : 'Look at it again');

/** The sets worth going back to: one puzzle by itself that is done is not. */
export const setsToShow = (sets: readonly PuzzleSetSummary[]): readonly PuzzleSetSummary[] => sets.filter(({ count, attempted, endless }) => endless || count > 1 || attempted < count);
