// What each place of the menu shows before one goes there: a real position, and one true sentence. What is not known yet is
// not made up: then there is no sentence, and the board stands at the start. Pure.
import type { AiGamesPage, BrilliantPage, Encyclopedia, GamesPage, NoteSummary, Path, Picture, ProgressReport, PuzzleSetSummary, TrainingOptions, WalkSummary } from '@/api/types';

import { countWord, dayText, plural } from '../format';
import { START_FEN } from '../store/model';
import type { Goes } from './places';

export interface Glance {
  readonly fen: string;
  readonly flip: boolean;
  /** Null while it is not known. */
  readonly says: string | null;
}

/** What the page has read. Undefined while it has not. */
export interface Known {
  readonly games?: GamesPage;
  readonly training?: TrainingOptions;
  readonly brilliant?: BrilliantPage;
  readonly sets?: readonly PuzzleSetSummary[];
  readonly walks?: readonly WalkSummary[];
  readonly path?: Path;
  readonly encyclopedia?: Encyclopedia;
  readonly progress?: ProgressReport;
  readonly ai?: AiGamesPage;
}

type Seen = Pick<Picture, 'fen' | 'orientation'>;
const glance = (board: Seen | null | undefined, says: string | null): Glance => ({ fen: board?.fen ?? START_FEN, flip: board?.orientation === 'black', says });
const NOTHING = glance(null, null);

/** "today", "yesterday" or "on 21 December", in the middle of a sentence. */
function when(iso: string, now: Date): string {
  const day = dayText(iso, now);
  return /^\d/.test(day) ? `on ${day}` : day.toLowerCase();
}
const capital = (words: string) => `${words[0]!.toUpperCase()}${words.slice(1)}`;

function gamesOf({ games: page }: Known, now: Date): Glance {
  if (!page) return NOTHING;
  const [last] = page.games;
  if (!last) return glance(null, 'Your games come here, and any other that you paste');
  if (page.total === 1) return glance(last.board, `One game, played ${when(last.ended_at, now)}`);
  return glance(last.board, `${page.total.toLocaleString('en')} games, the last one ${when(last.ended_at, now)}`);
}

/** What is due comes first, then a set that was begun, then the brilliant move of the day. */
function puzzlesOf({ training, brilliant, sets }: Known): Glance {
  const due = training?.again.due ?? 0;
  if (due > 0) return glance(training!.again.first, due === 1 ? 'One puzzle that went wrong comes back today' : `${capital(countWord(due))} puzzles that went wrong come back today`);
  const begun = sets?.find(({ attempted, count, endless }) => !endless && attempted > 0 && attempted < count);
  if (begun) return glance(begun.first_fen ? { fen: begun.first_fen, orientation: begun.orientation ?? 'white' } : null, `${begun.title}: ${begun.attempted} of ${begun.count} done`);
  const today = brilliant?.today;
  if (today) return glance(today, today.result === null ? 'A brilliant move to find today' : today.result === 'solved' ? 'You found the brilliant move of today' : 'The brilliant move of today, once more');
  return training && brilliant ? glance(null, 'Puzzles from your own games and from others') : NOTHING;
}

function lessonsOf({ walks, path }: Known): Glance {
  const begun = walks?.find(({ status }) => status !== 'done');
  if (begun) return glance(begun.board, `Go on with ${begun.title.replace(/^The /, 'the ')}`);
  const next = path?.steps.find(({ id }) => id === path.now);
  if (next) return glance(next.board, `Next: ${next.title}, about ${next.minutes} minutes`);
  return path ? glance(null, 'You have been through all of the steps') : NOTHING;
}

const DAY_MS = 86_400_000;

/** One note for each day, the same all day long, from those that have a position. */
export function noteOf(book: Encyclopedia, now: Date): NoteSummary | null {
  const notes = book.topics.flatMap((topic) => topic.notes).filter(({ board }) => board);
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / DAY_MS);
  // A step that has nothing in common with most counts goes through all of them, and not along one topic.
  return notes[(day * 131) % notes.length] ?? null;
}

function bookOf({ encyclopedia: book }: Known, now: Date): Glance {
  if (!book) return NOTHING;
  const note = noteOf(book, now);
  return glance(note?.board, note ? `${plural(book.count, 'note')}. Today: ${note.title}` : plural(book.count, 'note'));
}

function progressOf({ progress }: Known): Glance {
  if (!progress) return NOTHING;
  const { mistakes, analysed_games: seen, games_needed: needed } = progress;
  if (seen === 0) return glance(null, 'What costs you points, once your games were looked at');
  const [worst] = mistakes;
  if (seen < needed || !worst) return glance(worst?.board, `${plural(seen, 'game')} looked at so far`);
  return glance(worst.board, `Costs you most: ${worst.title[0]!.toLowerCase()}${worst.title.slice(1)}`);
}

function aiOf({ ai }: Known): Glance {
  if (!ai) return NOTHING;
  const live = ai.games.find(({ id }) => id === ai.running);
  if (live) return glance(live.board, `${live.white.name} plays ${live.black.name} now`);
  const [last] = ai.games;
  if (!last) return glance(null, 'Let two of them play, and watch');
  return glance(last.board, `${plural(ai.games.length, 'game')}. Last: ${last.white.name} against ${last.black.name}`);
}

export function glanceAt(goes: Goes, known: Known, now: Date = new Date()): Glance {
  switch (goes) {
    case 'play':
      return glance(null, 'Stockfish at the strength you like, or somebody beside you');
    case 'games':
      return gamesOf(known, now);
    case 'puzzles':
      return puzzlesOf(known);
    case 'lessons':
      return lessonsOf(known);
    case 'encyclopedia':
      return bookOf(known, now);
    case 'progress':
      return progressOf(known);
    case 'ai':
      return aiOf(known);
    case 'you':
      return NOTHING;
  }
}
