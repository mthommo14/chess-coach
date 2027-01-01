// What the search makes of what is typed: things to do, places, threads and everything in the library, and what fits best
// comes first. Pure.
import type { Color, EncyclopediaFound, GameSummary, LessonSummary, NoteSummary, PuzzleSetSummary, WalkSummary } from '@/api/types';

import { dayText, gameTitle, playedAt } from '../format';
import type { IconName } from '../Icon';
import type { Scheme } from '../scheme';
import { THEMES } from '../themes';
import { endFen, lineFrom } from '../store/line';
import { START_FEN, turnOf, type LibraryView } from '../store/model';
import type { ThreadColor } from '../threads';
import type { Answer } from './latest';
import { fit, FIT } from './match';
import { MENU_PLACES, PLACE_ICONS, PLACE_KEYS } from './places';

type Opening = EncyclopediaFound['openings'][number];

/** Where a row leads. The search only says it, and shell/lead.ts goes there. */
export type Goal =
  | { readonly do: 'new' | 'turn' | 'paste' | 'refresh' | 'begin' | 'two' | 'setup' | 'copyGame' | 'copyPosition' | 'picture' | 'keys' }
  /** At once, at the player's own level and without a clock. */
  | { readonly do: 'against'; readonly color: Color }
  | { readonly do: 'theme'; readonly theme: Scheme }
  | { readonly do: 'sounds' | 'engine'; readonly on: boolean }
  | { readonly do: 'practise'; readonly theme: string }
  | { readonly do: 'visit'; readonly view: LibraryView }
  | { readonly do: 'thread'; readonly id: string }
  /** How it should go is asked at the row before anything begins. */
  | { readonly do: 'teach'; readonly opening: Opening }
  | { readonly do: 'play'; readonly opening: Opening }
  | { readonly do: 'ask'; readonly words: string }
  | { readonly do: 'game'; readonly game: GameSummary }
  | { readonly do: 'set'; readonly set: PuzzleSetSummary }
  | { readonly do: 'lesson'; readonly lesson: LessonSummary }
  | { readonly do: 'walk'; readonly id: string; readonly title: string }
  | { readonly do: 'note'; readonly id: string };

/** What the rows are, in the order they stand in where they fit equally well. */
export const GROUPS = ['Do', 'Go to', 'Threads', 'Lessons', 'Encyclopedia', 'Openings', 'Puzzles', 'Games', 'Coach'] as const;
export type Group = (typeof GROUPS)[number];

export interface Found {
  readonly id: string;
  readonly group: Group;
  readonly title: string;
  readonly detail?: string;
  readonly hotkey?: string;
  /** Its position, for a small board beside it. */
  readonly fen?: string | null;
  readonly flip?: boolean;
  readonly color?: ThreadColor;
  /** What stands there where it has none, when the sign of its group says too little. */
  readonly icon?: IconName;
  /** The server found it for other words than those typed now. It stays until the next answer is here, and Enter does not take it unless it was chosen. */
  readonly old?: boolean;
  /** `more` shows the rest of a group, which begins with the row `next`. */
  readonly goal: Goal | { readonly do: 'more'; readonly group: Group; readonly next: string };
}

export interface Known {
  readonly threads: readonly { readonly id: string; readonly title: string; readonly about: string; readonly fen: string; readonly flip: boolean; readonly color: ThreadColor }[];
  readonly places: readonly { readonly view: LibraryView; readonly label: string }[];
  readonly sets: readonly PuzzleSetSummary[];
  readonly lessons: readonly LessonSummary[];
  readonly walks: readonly WalkSummary[];
  /** Every note of the encyclopedia, so that one is found by its name before the server has answered. */
  readonly notes: readonly NoteSummary[];
  /** The newest game of the player's own. */
  readonly last: GameSummary | null;
  /** What the server found last, and for which words: while somebody types on, those are the words before. */
  readonly games: Answer<readonly GameSummary[]> | null;
  readonly found: Answer<EncyclopediaFound> | null;
  /** How the games of the player's own account are fetched; not where there is no account. */
  readonly fetches: boolean;
  readonly dark: boolean;
  readonly sounds: boolean;
  readonly engine: boolean;
  /** The board on show has a game that can be copied. */
  readonly game: boolean;
  /** Nobody has a keyboard here. */
  readonly touch?: boolean;
}

/** So many of each kind, and the rest when it is asked for. */
const MOST = 2;

const SIGNS: Readonly<Record<Group, IconName>> = {
  Do: 'play', 'Go to': 'arrow-right-to-line', Threads: 'message-square', Lessons: PLACE_ICONS.lessons, Encyclopedia: PLACE_ICONS.encyclopedia, Openings: 'book-open', Puzzles: PLACE_ICONS.puzzles, Games: PLACE_ICONS.games, Coach: 'message-square',
};
/** What stands in front of a row that has no board. */
export const signOf = ({ icon, group }: Found): IconName => icon ?? SIGNS[group];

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

/** "Caro-Kann Defense: Alien Gambit" is the Alien Gambit of the Caro-Kann Defense. Moves after a name ("...4.d4 cxd4") are no part of it. */
export function openingName(whole: string): { readonly short: string; readonly family: string | null } {
  const name = whole.replace(/:?\s*\.\.\..*$/, '') || whole;
  const at = name.indexOf(': ');
  return at < 0 ? { short: name, family: null } : { short: name.slice(at + 2), family: name.slice(0, at) };
}

interface Command {
  readonly title: string;
  readonly icon: IconName;
  /** What else somebody calls it. */
  readonly names: readonly string[];
  readonly detail?: string;
  readonly hotkey?: string;
  readonly goal: Goal;
}

const against = (color: Color, name: string): Command => ({
  title: `Play ${name} against Stockfish`,
  icon: 'play',
  names: [name, `play as ${name}`, `${name} pieces`, `new game as ${name}`],
  detail: 'Near your level, without a clock',
  goal: { do: 'against', color },
});

function commandsFor({ fetches, dark, sounds, engine, game, touch = false }: Known): readonly Command[] {
  const now = (on: boolean) => (on ? 'It is on now' : undefined);
  return [
    { title: 'New thread', icon: 'plus', names: ['new chat', 'new board', 'new conversation'], hotkey: 'Alt N', goal: { do: 'new' } },
    { title: 'Play a new game', icon: 'play', names: ['play', 'play stockfish', 'play computer', 'play against stockfish', 'stockfish', 'clock', 'timer', 'blitz', 'rapid', 'bullet'], goal: { do: 'begin' } },
    against('white', 'White'),
    against('black', 'Black'),
    { title: 'Play a person here', icon: 'users', names: ['play friend', 'friend', 'two players', 'game for two', 'person'], detail: 'Two of you at one board', goal: { do: 'two' } },
    { title: 'Turn the board', icon: 'arrow-down-up', names: ['flip', 'flip board', 'rotate board', 'other side'], hotkey: 'F', goal: { do: 'turn' } },
    { title: engine ? 'Turn the engine off' : 'Turn the engine on', icon: engine ? 'chances' : 'chances-off', names: ['engine', 'evaluation', 'eval bar', 'chances', 'win chance', 'analysis'], detail: 'Each side\'s chance to win, beside the board', hotkey: 'V', goal: { do: 'engine', on: !engine } },
    { title: 'Set up a position', icon: 'board', names: ['board editor', 'edit position', 'place pieces', 'empty board'], goal: { do: 'setup' } },
    { title: 'Paste a game or a position', icon: 'clipboard-paste', names: ['pgn', 'fen', 'import', 'add game', 'upload'], goal: { do: 'paste' } },
    ...(fetches ? [{ title: 'Look for new games', icon: 'refresh-cw', names: ['refresh', 'fetch', 'sync', 'update games', 'chess.com', 'lichess'], goal: { do: 'refresh' } } as const] : []),
    ...(game ? [{ title: 'Copy the game', icon: 'copy', names: ['copy pgn', 'export', 'pgn', 'download game'], goal: { do: 'copyGame' } } as const] : []),
    { title: 'Copy the position', icon: 'copy', names: ['copy fen', 'fen'], goal: { do: 'copyPosition' } },
    { title: 'Save a picture of the board', icon: 'image', names: ['picture', 'image', 'screenshot', 'share', 'png'], goal: { do: 'picture' } },
    { title: 'Dark theme', icon: 'moon', names: ['dark', 'dark mode', 'night', 'theme'], detail: now(dark), goal: { do: 'theme', theme: 'dark' } },
    { title: 'Light theme', icon: 'sun', names: ['light', 'light mode', 'day', 'theme'], detail: now(!dark), goal: { do: 'theme', theme: 'light' } },
    { title: sounds ? 'Turn the sounds off' : 'Turn the sounds on', icon: sounds ? 'volume-x' : 'volume-2', names: ['sound', 'mute', 'volume'], goal: { do: 'sounds', on: !sounds } },
    ...(touch ? [] : [{ title: 'All keys', icon: 'keyboard', names: ['keyboard', 'shortcuts', 'hotkeys', 'help'], hotkey: '?', goal: { do: 'keys' } } as const]),
  ];
}

/** Before anything is typed there are the places, in their own order. */
const PLACES: readonly Found[] = MENU_PLACES.map(({ goes, label }) => ({ id: `place:${goes}`, group: 'Go to', title: label, icon: PLACE_ICONS[goes], hotkey: PLACE_KEYS[goes], goal: { do: goes === 'play' ? 'begin' : 'visit', view: goes } as Goal }));

const ends = new WeakMap<Opening, { readonly fen: string; readonly flip: boolean }>();
/** Where the moves of an opening lead, from the side that it belongs to: the one that made its last move. */
export function endOf(opening: Opening) {
  let end = ends.get(opening);
  if (!end) {
    const fen = endFen(lineFrom(START_FEN, opening.moves, 'engine'));
    ends.set(opening, (end = { fen, flip: turnOf(fen) === 'white' }));
  }
  return end;
}

/** Other words for the places of the library. */
const ALSO: Readonly<Record<LibraryView, readonly string[]>> = {
  play: [],
  games: ['history', 'analysis', 'reviews'],
  puzzles: ['tactics', 'training', 'practice', 'puzzle sets'],
  lessons: ['openings', 'courses', 'drills', 'learn'],
  ai: ['models', 'bots', 'watch'],
  encyclopedia: ['articles', 'reference', 'library'],
  progress: ['rating', 'statistics', 'stats', 'graph', 'accuracy'],
  you: ['you', 'account', 'profile', 'appearance', 'options', 'preferences', 'colours', 'colors', 'pieces', 'level', 'sign out', 'log out'],
};
/** The page about the player is called by their name in the list, and nobody looks for their settings under that. */
const SETTINGS = 'Settings';

/** What a theme of puzzles is called in its own words, "rook endgame", and in ours. */
const themeNames = (theme: string, title: string) => [title, theme.replace(/([a-z])([A-Z\d])/g, '$1 $2')];

/** What was typed as a sentence is meant for the coach, so then asking comes first. */
export const isSentence = (words: string): boolean => /\?$/.test(words) || words.split(' ').length > 5;

/**
 * The row that Enter takes when no other was chosen. A name that is found is never sent to the coach by accident, and before
 * anything is typed none of the places is meant more than another.
 */
export function bestOf(typed: string, found: readonly Found[]): number {
  const words = typed.trim();
  return words === '' ? -1 : isSentence(words) ? 0 : Math.max(0, found.findIndex((one) => one.goal.do !== 'ask'));
}

interface Ranked {
  readonly row: Found;
  readonly fit: number;
}

/** The group with the best row comes first, and in each the best row. Two of each, and the rest behind one more, unless it is `open`. */
function inOrder(ranked: readonly Ranked[], open: ReadonlySet<Group>): readonly Found[] {
  const groups = GROUPS.flatMap((group) => {
    const rows = ranked.filter(({ row }) => row.group === group).sort((a, b) => b.fit - a.fit);
    return rows.length > 0 ? [{ group, rows }] : [];
  });
  return groups
    .sort((a, b) => b.rows[0]!.fit - a.rows[0]!.fit)
    .flatMap(({ group, rows }): readonly Found[] => {
      const all = rows.map(({ row }) => row);
      // One more row takes no more room than the words that there is one.
      if (open.has(group) || all.length <= MOST + 1) return all;
      return [...all.slice(0, MOST), { id: `more:${group}`, group, title: `${all.length - MOST} more`, goal: { do: 'more', group, next: all[MOST]!.id } }];
    });
}

const NONE: ReadonlySet<Group> = new Set();

/** `open` are the groups of which everything is shown. */
export function find(typed: string, known: Known, { open = NONE, now = new Date() }: { readonly open?: ReadonlySet<Group>; readonly now?: Date } = {}): readonly Found[] {
  const words = typed.trim();
  if (words === '') return PLACES;
  const doing = (one: Command): Found => ({ id: one.title, group: 'Do', title: one.title, detail: one.detail, icon: one.icon, hotkey: one.hotkey, goal: one.goal });
  const thread = (one: Known['threads'][number]): Found => ({ id: `thread:${one.id}`, group: 'Threads', title: one.title, detail: one.about, fen: one.fen, flip: one.flip, color: one.color, goal: { do: 'thread', id: one.id } });

  const { verb, about } = meaningOf(words);
  // "Play" alone is about nothing yet.
  const subject = about || words;
  /** Something is meant by the whole of what was typed, "play black", or by what it is about, "show me my games". */
  const either = (names: readonly string[]) => Math.max(fit(words, names), fit(subject, names));
  const fitting = (rows: readonly Ranked[]) => rows.filter((one) => one.fit > FIT.none);

  const actions = fitting(commandsFor(known).map((one) => ({ row: doing(one), fit: either([one.title, ...one.names]) })));
  const places = fitting(
    // "Play a new game" leads to the page of that name already.
    known.places.filter(({ view }) => view !== 'play').map(({ view, label }): Ranked => {
      const title = view === 'you' ? SETTINGS : label;
      const detail = view === 'you' ? `${label === 'You' ? '' : `${label}: `}your level, the look and the sounds` : undefined;
      return { row: { id: `place:${view}`, group: 'Go to', title, detail, icon: PLACE_ICONS[view], hotkey: PLACE_KEYS[view], goal: { do: 'visit', view } }, fit: either([title, label, ...ALSO[view]]) };
    }),
  );

  // The answer before stays in the list until the next one is here, so that nothing jumps with each letter.
  const asked = askedAbout(words);
  const age = (answer: Answer<unknown> | null): Pick<Found, 'old'> => (answer !== null && answer.words !== asked ? { old: true } : {});

  const game = (one: GameSummary): Found => ({
    id: `game:${one.id}`,
    group: 'Games',
    title: gameTitle(one),
    detail: [one.opening && openingName(one.opening).short, dayText(playedAt(one), now)].filter(Boolean).join(', '),
    ...shown(one),
    goal: { do: 'game', game: one },
  });
  const { last } = known;
  const newest = last ? fitting([{ row: { ...game(last), title: `Your last game: ${gameTitle(last)}` }, fit: either(['last game', 'latest game', 'newest game', 'review last game']) }]) : [];
  const games = (known.games?.data ?? [])
    .filter((one) => newest.length === 0 || one.id !== last?.id)
    .map((one) => ({ row: { ...game(one), ...age(known.games) }, fit: fit(subject, [one.opponent, one.opening ? openingName(one.opening).short : ''], one.players, one.opening, gameTitle(one)) }));

  // The server finds a note by what is in it as well. It knows better which comes first among those that fit equally well.
  const read = known.found?.data.notes ?? [];
  const here = new Set(read.map(({ id }) => id));
  const notes = [...read, ...known.notes.filter(({ id }) => !here.has(id))].flatMap((one): Ranked[] => {
    const named = fit(subject, [one.title]);
    const old = named === FIT.none ? age(known.found) : {};
    return named > FIT.none || here.has(one.id) ? [{ row: { id: `note:${one.id}`, group: 'Encyclopedia', title: one.title, detail: one.about, ...shown(one), ...old, goal: { do: 'note', id: one.id } }, fit: named }] : [];
  });

  // The server forgives a slip in the name of an opening. Where the words mean something else here, it was no slip.
  const other = actions.length + places.length > 0;
  const openings = (known.found?.data.openings ?? []).flatMap((opening): Ranked[] => {
    const { short, family } = openingName(opening.name);
    const named = fit(subject, [short], opening.name);
    if (other && named === FIT.none) return [];
    const teach: Found = { id: `teach:${opening.name}`, group: 'Openings', title: `Teach me the ${short}`, detail: family ? `A lesson on the ${family}` : 'A lesson with the coach', ...endOf(opening), ...age(known.found), goal: { do: 'teach', opening } };
    const move = Math.floor(opening.moves.length / 2) + 1;
    const play: Found = { id: `play:${opening.name}`, group: 'Openings', title: `Play the ${short} against Stockfish`, detail: `From move ${move}`, ...endOf(opening), ...age(known.found), goal: { do: 'play', opening } };
    // Who says what they want of it wants that before anything else that is called so.
    return (verb === 'teach' ? [teach] : verb === 'play' ? [play] : [teach, play]).map((row) => ({ row, fit: verb && about ? named + FIT.start : named }));
  });

  const things: readonly Ranked[] = fitting([
    ...known.threads.map((one) => ({ row: thread(one), fit: fit(subject, [one.title], one.about) })),
    ...known.walks.map((one): Ranked => ({ row: { id: `walk:${one.id}`, group: 'Lessons', title: one.title, detail: one.status === 'done' ? 'Done' : 'Started', ...shown(one), goal: { do: 'walk', id: one.id, title: one.title } }, fit: fit(subject, [one.title], one.opening?.name) })),
    ...known.lessons.map((one): Ranked => {
      const title = openingName(one.opening.name).short;
      return { row: { id: `lesson:${one.id}`, group: 'Lessons', title, detail: `${one.drilled_lines} of ${one.line_count} lines done`, ...shown(one), goal: { do: 'lesson', lesson: one } }, fit: fit(subject, [title, one.title], one.opening.name) };
    }),
    ...known.sets.map((one): Ranked => ({ row: { id: `set:${one.id}`, group: 'Puzzles', title: one.title, detail: `${one.endless ? one.attempted : `${one.attempted} of ${one.count}`} done`, fen: one.first_fen, flip: one.orientation === 'black', goal: { do: 'set', set: one } }, fit: fit(subject, [one.title]) })),
    ...THEMES.map(({ theme, title, about: says }): Ranked => ({ row: { id: `theme:${theme}`, group: 'Puzzles', title: `Puzzles: ${title.toLowerCase()}`, detail: says, goal: { do: 'practise', theme } }, fit: Math.max(fit(subject, themeNames(theme, title)), fit(subject, [`${title} puzzles`, `puzzles ${title}`])) })),
  ]);

  const found = inOrder([...actions, ...places, ...things, ...notes, ...openings, ...newest, ...games], open);
  const sentence = isSentence(words);
  const ask: Found = { id: 'ask', group: 'Coach', title: sentence || found.length > 0 ? `Ask the coach: ${words}` : 'Ask the coach about it', goal: { do: 'ask', words } };
  return sentence ? [ask, ...found] : [...found, ask];
}
