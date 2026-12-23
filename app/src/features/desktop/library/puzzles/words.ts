// What the page of puzzles says and offers, from what the server knows of this player. Pure. Nothing here may tell the
// answer of a puzzle that is still to be solved: a missed move is named by its game, never by the move.
import type { BrilliantKind, BrilliantPage, LevelName, ProgressReport, PuzzleSetSummary, PuzzleStart, PuzzleStarts, TrainingOptions } from '@/api/types';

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

// ---------- the lead ----------

/** What the buttons under the lead do. */
export type Lead = { readonly lead: string; readonly about: string } & (
  | { readonly does: 'solve' | 'again' | 'pick' }
  | { readonly does: 'goOn' | 'another'; readonly set: string }
);

/** One true sentence about today: the brilliant move of the day, then what is due, then a question. */
export function leadOf({ today }: Pick<BrilliantPage, 'today'>, { due }: TrainingOptions['again']): Lead {
  if (today) {
    const rated = today.rating === null ? '' : ` Rated ${today.rating}.`;
    if (today.set_id === null) return { does: 'solve', lead: `${colorName(today.orientation)} gives something away here, and it works.`, about: `Today’s brilliant move, from a real game.${rated}` };
    const set = today.set_id;
    if (today.result === 'solved') return { does: 'another', set, lead: 'You found today’s brilliant move.', about: 'There is another one tomorrow, and as many as you like now.' };
    if (today.result === 'failed') return { does: 'another', set, lead: 'Today’s brilliant move got away.', about: 'It comes back in a few days. There are others now.' };
    return { does: 'goOn', set, lead: 'Today’s brilliant move is still open.', about: `It is from a real game.${rated}` };
  }
  if (due === 1) return { does: 'again', lead: 'A puzzle is waiting to come back.', about: 'It went wrong last time. See whether you have it now.' };
  if (due > 1) return { does: 'again', lead: `${due} puzzles are waiting to come back.`, about: 'They went wrong last time. See whether you have them now.' };
  return { does: 'pick', lead: 'What do you want to practise?', about: 'Pick something here, or say it in your own words.' };
}

// ---------- what there is to practise ----------

export interface Idea {
  readonly id: string;
  readonly title: string;
  readonly start: PuzzleStart;
}

const isPromotion = ({ kind }: { readonly kind: BrilliantKind }) => Number(kind === 'underpromotion');

/** The kinds of brilliant move that have a puzzle at this level: the sacrifices, and then the one that is not. */
export const kindsOf = ({ kinds }: Pick<BrilliantPage, 'kinds'>, starts: PuzzleStarts): readonly (Idea & { readonly kind: BrilliantKind })[] =>
  [...kinds].sort((a, b) => isPromotion(a) - isPromotion(b)).flatMap(({ kind, title }) => {
    const start = starts.kinds[kind];
    return start ? [{ id: `kind:${kind}`, kind, title, start }] : [];
  });

/** The ideas, with how many of each were solved the first time they were tried. */
export const ideasOf = (starts: PuzzleStarts, rates: ProgressReport['puzzles']['themes']): readonly (Idea & { readonly theme: string; readonly about: string; readonly end: string | null })[] =>
  THEMES.flatMap(({ theme, title, about }) => {
    const start = starts.themes[theme];
    const rate = rates.find((one) => one.theme === theme);
    return start ? [{ id: `theme:${theme}`, theme, title, about, start, end: rate && rate.tried > 0 ? `${rate.first_try} of ${rate.tried} right` : null }] : [];
  });

/** The brilliant moves the player missed: as many as the set that opens has. */
export function missedWords({ missed, to_solve: { count, first } }: Pick<BrilliantPage['mine'], 'missed' | 'to_solve'>): { readonly title: string; readonly detail: string } {
  const from = missed.moves.find(({ puzzle_id }) => puzzle_id === first?.puzzle_id)?.game.opponent;
  const which = count === 1 ? 'It' : 'The first one';
  return { title: `${count} you could have played`, detail: from ? `${which} is from your game against ${from}` : 'Moves you missed, to find now' };
}

// ---------- the player's sets ----------

/** "3 of 10 done", "7 of 10 the first time", "12 done", or how many there are. */
export function setWords({ count, attempted, solved_first_try: first, endless }: Pick<PuzzleSetSummary, 'count' | 'attempted' | 'solved_first_try' | 'endless'>): string {
  if (endless) return attempted > 0 ? `${attempted} done, no end` : 'No end';
  if (attempted === 0) return count === 1 ? '1 puzzle' : `${count} puzzles`;
  if (attempted < count) return `${attempted} of ${count} done`;
  if (count === 1) return first === 1 ? 'Solved the first time' : 'Done';
  return `${first} of ${count} the first time`;
}

/** The sets worth going back to: one puzzle by itself that is done is not. */
export const setsToShow = (sets: readonly PuzzleSetSummary[]): readonly PuzzleSetSummary[] => sets.filter(({ count, attempted, endless }) => endless || count > 1 || attempted < count);
