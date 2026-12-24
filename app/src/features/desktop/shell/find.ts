// What the search makes of what is typed: things to do first, then threads and everything in the library. Pure.
import type { EncyclopediaFound, GameSummary, LessonSummary, PuzzleSetSummary, WalkSummary } from '@/api/types';

import { dayText, outcomeText } from '../format';
import type { LibraryView } from '../store/model';
import type { ThreadColor } from '../threads';
import type { Answer } from './latest';

type Opening = EncyclopediaFound['openings'][number];

/** Where a row leads. The search only says it, and shell/lead.ts goes there. */
export type Goal =
  | { readonly do: 'new' | 'turn' | 'paste' | 'refresh' | 'begin' | 'setup' }
  | { readonly do: 'visit'; readonly view: LibraryView }
  | { readonly do: 'thread'; readonly id: string }
  | { readonly do: 'teach' | 'play'; readonly opening: Opening }
  | { readonly do: 'ask'; readonly words: string }
  | { readonly do: 'game'; readonly game: GameSummary }
  | { readonly do: 'set'; readonly set: PuzzleSetSummary }
  | { readonly do: 'lesson'; readonly lesson: LessonSummary }
  | { readonly do: 'walk'; readonly id: string; readonly title: string }
  | { readonly do: 'note'; readonly id: string };

export interface Found {
  readonly id: string;
  readonly group: 'Do' | 'Threads and library';
  readonly title: string;
  readonly detail?: string;
  readonly end?: string;
  readonly hotkey?: string;
  /** Its position, for a small board beside it. */
  readonly fen?: string | null;
  readonly flip?: boolean;
  readonly color?: ThreadColor;
  /** The server found it for other words than those typed now. It stays until the next answer is here, and Enter does not take it unless it was chosen. */
  readonly old?: boolean;
  readonly goal: Goal;
}

export interface Known {
  readonly threads: readonly { readonly id: string; readonly title: string; readonly about: string; readonly fen: string; readonly flip: boolean; readonly color: ThreadColor }[];
  readonly places: readonly { readonly view: LibraryView; readonly label: string }[];
  readonly sets: readonly PuzzleSetSummary[];
  readonly lessons: readonly LessonSummary[];
  readonly walks: readonly WalkSummary[];
  /** What the server found last, and for which words: while somebody types on, those are the words before. */
  readonly games: Answer<readonly GameSummary[]> | null;
  readonly found: Answer<EncyclopediaFound> | null;
  /** How the games of the player's own account are fetched; not where there is no account. */
  readonly fetches: boolean;
}

const MOST = 4;
/** With nothing typed: what can be done, and the threads used last. */
const NEWEST = 5;

/** The position the server gives a row of any list, for the small board beside it. */
const shown = (one: { readonly id: string; readonly board?: { readonly fen: string; readonly orientation: 'white' | 'black' } | null }) => ({ fen: one.board?.fen, flip: one.board?.orientation === 'black' });

/** "Teach me the vienna" is about "vienna", and wants to be taught. */
export function meaningOf(typed: string): { readonly verb: 'teach' | 'play' | null; readonly about: string } {
  const words = typed.trim().replace(/\s+/g, ' ');
  const teach = /^(?:teach|show|learn|explain)(?: me| us)?(?: about| how to play)?(?: the| a)?(?: |$)/i.exec(words);
  const play = /^(?:play|practi[sc]e)(?: me| against| with)?(?: the| a)?(?: |$)/i.exec(words);
  const verb = teach ? 'teach' : play ? 'play' : null;
  return { verb, about: words.slice((teach ?? play)?.[0].length ?? 0).replace(/ (?:against|with|vs) stockfish$/i, '') };
}

/** What the server is asked about, and so the words that an answer of it belongs to. */
export const askedAbout = (typed: string): string => meaningOf(typed).about.trim();

/** Every word that was typed begins a word of the text: "vie gam" fits "Vienna Gambit". */
export function fits(typed: string, ...texts: readonly (string | null | undefined)[]): boolean {
  const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase();
  const words = plain(texts.filter(Boolean).join(' ')).split(/[^\p{L}\p{N}]+/u);
  return plain(typed).split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((one) => words.some((word) => word.startsWith(one)));
}

/** "Caro-Kann Defense: Alien Gambit" is the Alien Gambit of the Caro-Kann Defense. Moves after a name ("...4.d4 cxd4") are no part of it. */
export function openingName(whole: string): { readonly short: string; readonly family: string | null } {
  const name = whole.replace(/:?\s*\.\.\..*$/, '') || whole;
  const at = name.indexOf(': ');
  return at < 0 ? { short: name, family: null } : { short: name.slice(at + 2), family: name.slice(0, at) };
}

const COMMANDS: readonly { readonly title: string; readonly also: string; readonly hotkey?: string; readonly goal: Goal }[] = [
  { title: 'New thread', also: 'new chat board conversation', hotkey: 'Alt N', goal: { do: 'new' } },
  { title: 'Turn the board', also: 'flip rotate side', hotkey: 'F', goal: { do: 'turn' } },
  { title: 'A new game', also: 'play against stockfish computer opponent person friend two players clock timer', goal: { do: 'begin' } },
  { title: 'Set up a position', also: 'empty board place pieces editor', goal: { do: 'setup' } },
  { title: 'Paste a game or a position', also: 'pgn fen import add', goal: { do: 'paste' } },
];
/** Other words for the places of the library. */
const ALSO: Readonly<Record<LibraryView, string>> = {
  games: 'history import analysis reviews',
  puzzles: 'tactics training practice sets',
  lessons: 'openings courses drills learn',
  ai: 'models bots watch',
  encyclopedia: 'articles reference library',
  progress: 'rating statistics stats graph',
  you: 'you settings account profile appearance theme dark light colours colors pieces sounds level sign out',
};
const REFRESH = { title: 'Look for new games', also: 'refresh fetch chess.com lichess analyse', goal: { do: 'refresh' } } as const;

/** What was typed as a sentence is meant for the coach, so then asking comes first. */
const isSentence = (words: string) => /\?$/.test(words) || words.split(' ').length > 5;

/** The row that Enter takes when no other was chosen. A name that is found is never sent to the coach by accident. */
export const bestOf = (typed: string, found: readonly Found[]): number => (isSentence(typed.trim()) ? 0 : Math.max(0, found.findIndex((one) => one.goal.do !== 'ask')));

export function find(typed: string, known: Known, now: Date = new Date()): readonly Found[] {
  const words = typed.trim();
  const commands = known.fetches ? [...COMMANDS, REFRESH] : COMMANDS;
  const doing = commands.filter((one) => fits(words, one.title, one.also)).map((one): Found => ({ id: one.title, group: 'Do', title: one.title, hotkey: 'hotkey' in one ? one.hotkey : undefined, goal: one.goal }));
  const threads = known.threads.map((one): Found => ({ id: `thread:${one.id}`, group: 'Threads and library', title: one.title, detail: one.about, end: 'Thread', fen: one.fen, flip: one.flip, color: one.color, goal: { do: 'thread', id: one.id } }));
  if (words === '') return [...doing, ...threads.slice(0, NEWEST)];
  const places = known.places
    .filter((one) => fits(words, one.label, ALSO[one.view]))
    .map((one): Found => ({ id: `place:${one.view}`, group: 'Threads and library', title: one.label, detail: one.view === 'you' ? 'You and your settings' : undefined, end: 'Library', goal: { do: 'visit', view: one.view } }));

  const { verb, about } = meaningOf(words);
  // The answer before stays in the list until the next one is here, so that nothing jumps with each letter.
  const asked = askedAbout(words);
  const age = (answer: Answer<unknown> | null): Pick<Found, 'old'> => (answer !== null && answer.words !== asked ? { old: true } : {});
  // The server forgives a slip in the name of an opening. Where the words mean something else here, it was no slip.
  const all = known.found?.data.openings ?? [];
  const meant = doing.length + places.length > 0 ? all.filter((one) => fits(about, one.name)) : all;
  const openings = meant.slice(0, verb ? 3 : 2).flatMap((opening): Found[] => {
    const { short, family } = openingName(opening.name);
    const teach: Found = { id: `teach:${opening.name}`, group: 'Do', title: `Teach me the ${short}`, detail: family ? `A lesson on the ${family}` : 'A lesson with the coach', ...age(known.found), goal: { do: 'teach', opening } };
    const move = Math.floor(opening.moves.length / 2) + 1;
    const play: Found = { id: `play:${opening.name}`, group: 'Do', title: `Play the ${short} against Stockfish`, detail: `From move ${move}`, ...age(known.found), goal: { do: 'play', opening } };
    return verb === 'teach' ? [teach] : verb === 'play' ? [play] : [teach, play];
  });
  const things: Found[] = [
    ...threads.filter((one) => fits(about, one.title, one.detail)),
    ...known.walks.filter((one) => fits(about, one.title, one.opening?.name)).map((one): Found => ({ id: `walk:${one.id}`, group: 'Threads and library', title: one.title, detail: one.status === 'done' ? 'Lesson, done' : 'Lesson, started', end: 'Lesson', ...shown(one), goal: { do: 'walk', id: one.id, title: one.title } })),
    ...known.lessons.filter((one) => fits(about, one.title, one.opening.name)).map((one): Found => ({ id: `lesson:${one.id}`, group: 'Threads and library', title: openingName(one.opening.name).short, detail: `Lesson, ${one.drilled_lines} of ${one.line_count} done`, end: 'Lesson', ...shown(one), goal: { do: 'lesson', lesson: one } })),
    ...known.sets.filter((one) => fits(about, one.title)).map((one): Found => ({ id: `set:${one.id}`, group: 'Threads and library', title: one.title, detail: `Puzzles, ${one.endless ? one.attempted : `${one.attempted} of ${one.count}`} done`, end: 'Puzzles', fen: one.first_fen, flip: one.orientation === 'black', goal: { do: 'set', set: one } })),
    ...(known.games?.data ?? []).slice(0, MOST + 2).map((one): Found => ({
      id: `game:${one.id}`,
      group: 'Threads and library',
      title: outcomeText(one.outcome, one.opponent),
      detail: [one.opening && openingName(one.opening).short, dayText(one.ended_at, now)].filter(Boolean).join(', '),
      end: 'Game',
      ...shown(one),
      ...age(known.games),
      goal: { do: 'game', game: one },
    })),
    ...(known.found?.data.notes ?? []).slice(0, MOST).map((one): Found => ({ id: `note:${one.id}`, group: 'Threads and library', title: one.title, detail: one.about, end: 'Encyclopedia', ...age(known.found), goal: { do: 'note', id: one.id } })),
  ];
  const sentence = isSentence(words);
  const ask: Found = {
    id: 'ask',
    group: 'Do',
    title: sentence || things.length + openings.length + doing.length + places.length > 0 ? `Ask the coach: ${words}` : 'Ask the coach about it',
    goal: { do: 'ask', words },
  };
  return [...(sentence ? [ask] : []), ...openings, ...doing, ...(sentence ? [] : [ask]), ...places, ...things];
}
