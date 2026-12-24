// What the page about the player says: who they are, how well they play and how that is known, and what goes with them
// when they are removed. Pure.
import type { Job, LevelName, NoteKind, Player, PlayerDetails, PlayerSite, TimeClass, TrainingPlan } from '@/api/types';
import { calledOf } from '@/features/players/usePlayers';

import { lowerFirst, onDay, plural, upperFirst } from '../../format';
import { doingWords } from '../../shell/first/told';
import { SITE_NAME, speedName, troubleOf, type Failure, type Trouble, type Visit } from '../../shell/first/visit';

export const LEVEL_NAME: Readonly<Record<LevelName, string>> = { new: 'New to chess', beginner: 'Beginner', club: 'Club level', strong: 'Strong player', master: 'Master' };

/** The levels to choose from, with who is meant. The numbers are rapid ratings on Chess.com (docs/api.md). */
const LEVELS: readonly { readonly level: LevelName; readonly says: string }[] = [
  { level: 'new', says: 'You are learning how the pieces move' },
  { level: 'beginner', says: 'You know the rules, up to a rating of 1000' },
  { level: 'club', says: 'You play regularly, 1000 to 1600' },
  { level: 'strong', says: 'You play in a club or in tournaments, 1600 to 2200' },
  { level: 'master', says: 'You have a title, or play like it' },
];

export interface LevelChoice {
  readonly id: string;
  /** What is kept when it is picked. Null goes by the rating again. */
  readonly level: LevelName | null;
  readonly label: string;
  readonly says: string;
}

const BY_RATING = 'rating';

/** What somebody can pick for their level. Who has a rating can go by that. */
export function levelChoices({ level, rating }: Pick<PlayerDetails, 'level' | 'rating'>): readonly LevelChoice[] {
  const own = LEVELS.map(({ level: one, says }): LevelChoice => ({ id: one, level: one, label: LEVEL_NAME[one], says }));
  if (level.by_rating === null) return own;
  const from = rating ? `, from your ${speedName(rating.time_class, rating.site)} rating of ${rating.value} on ${SITE_NAME[rating.site]}` : '';
  return [{ id: BY_RATING, level: null, label: 'What my rating says', says: `${LEVEL_NAME[level.by_rating]}${from}` }, ...own];
}

/** Which of them is picked. None while nobody has said, and there is no rating. */
export const pickedLevel = ({ level }: Pick<PlayerDetails, 'level'>): string | null => (level.source === 'rating' ? BY_RATING : level.source === 'said' ? level.name : null);

/** The kinds of games to choose from, as they are called where this player plays. */
export const speedChoices = (site: PlayerSite | null): readonly { readonly value: TimeClass; readonly label: string }[] =>
  (['rapid', 'blitz', 'bullet', 'daily'] as const).map((value) => ({ value, label: upperFirst(speedName(value, site)) }));

/** "Club level, from your rapid rating of 1134 on Chess.com." */
export function levelWords({ level, rating, site }: Pick<PlayerDetails, 'level' | 'rating' | 'site'>): string {
  const name = LEVEL_NAME[level.name];
  switch (level.source) {
    case 'rating':
      return rating ? `${name}, from your ${speedName(rating.time_class, rating.site)} rating of ${rating.value} on ${SITE_NAME[rating.site]}.` : `${name}, from your rating.`;
    case 'said': {
      const other = level.by_rating !== null && level.by_rating !== level.name;
      return `${name}, as you told me.${other ? ` Your rating${site ? ` on ${SITE_NAME[site]}` : ''} would say ${lowerFirst(LEVEL_NAME[level.by_rating!])}.` : ''}`;
    }
    case 'unknown':
      return `${name}, until I know better.`;
  }
}

/** "412 games are here, and I have looked at 230 of them." Null for who has none and no account they could come from. */
export function gamesWords({ games, analysed_games: seen, site }: Pick<PlayerDetails, 'games' | 'analysed_games' | 'site'>): string | null {
  if (games === 0) return site ? 'None of your games are here yet.' : null;
  if (games === 1) return `1 game is here, and I have ${seen === 1 ? 'looked at it' : 'not looked at it yet'}.`;
  return `${plural(games, 'game')} are here, and I have looked at ${seen === games ? 'all' : seen === 0 ? 'none' : seen.toLocaleString('en')} of them.`;
}

/** "example_player on Chess.com" */
export const accountWords = ({ site, username }: Pick<Player, 'site' | 'username'>): string => (site ? `${username} on ${SITE_NAME[site]}` : 'No account');

/** What is beside a name in a list of players, where the name alone says less. */
export const detailOf = (player: Pick<Player, 'site' | 'username' | 'name'>): string => (player.site && player.name ? accountWords(player) : player.site ? SITE_NAME[player.site] : 'Without an account');

/** When their games were last fetched. */
export function fetchedWords(at: string | null, now: Date = new Date()): string {
  return at === null ? 'Not fetched yet' : `Last fetched ${onDay(at, now)}`;
}

/** Beside the look for new games: how far it is, what went wrong with it, or when it was last done. */
export function fetchingWords(job: Job | null, at: string | null, now?: Date): string {
  if (job?.status === 'failed') return job.error ?? 'That did not work. Try it again.';
  return job ? doingWords(job) : fetchedWords(at, now);
}

/** What stands in the way of an account. Who is here already has nothing to start without it. */
export function accountTrouble(visit: Pick<Visit, 'site' | 'username' | 'step'>, failure: Failure): Trouble {
  const trouble = troubleOf(visit, failure);
  if (trouble.waits) return { ...trouble, says: 'I cannot reach ChessBrain. Start it on its computer, and try again.', remedies: ['again'], waits: false };
  return trouble.remedies.includes('without') ? { ...trouble, says: `${SITE_NAME[visit.site]} is not answering. Try again in a moment.`, remedies: ['again'] } : trouble;
}

/** What a note of the coach is, over its words. */
export const NOTE_WORDS: Readonly<Record<NoteKind, string>> = { goal: 'Your goal', preference: 'How you like it', session: 'What we worked on', check: 'To look at next time' };

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
/** "Saturday 26 December", for a date without a time. */
export const dayWords = (date: string): string => DAY.format(new Date(`${date}T00:00:00Z`)).replace(',', '');

/** Under the name of a plan: what it has for today, or when it begins or ended. */
export function planWords({ days, today }: Pick<TrainingPlan, 'days' | 'today'>): string {
  const now = days.find(({ on }) => on === today);
  if (now) return `Today: ${now.what}`;
  return today < days[0]!.on ? `Begins on ${dayWords(days[0]!.on)}` : `Ended on ${dayWords(days.at(-1)!.on)}`;
}

function listOf(parts: readonly string[]): string {
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** The question before somebody signs out of a browser that has the only copy of something in these threads. */
export const leavingWords = (names: readonly string[]): string =>
  `${names.length === 1 ? `Something in "${names[0]!}"` : `Something in ${plural(names.length, 'thread')}`} is only in this browser, and is gone when you sign out.`;

/** The question before somebody is removed. What is not there is not counted. */
export function removing(player: Pick<PlayerDetails, 'name' | 'username' | 'games' | 'saved'>): { readonly asks: string; readonly says: string } {
  const { games, saved } = player;
  const parts = [
    games > 0 ? plural(games, 'game') : null,
    saved.puzzle_sets > 0 ? plural(saved.puzzle_sets, 'puzzle set') : null,
    saved.lessons > 0 ? plural(saved.lessons, 'lesson') : null,
    saved.chats > 0 ? plural(saved.chats, 'conversation') : null,
  ].filter((part) => part !== null);
  const called = calledOf(player);
  return {
    asks: called === 'You' ? 'Remove this player?' : `Remove ${called}?`,
    says: parts.length > 0 ? `Their ${listOf(parts)} ${parts.length === 1 && parts[0]!.startsWith('1 ') ? 'leaves' : 'leave'} ChessBrain. Nothing is erased, and you can bring them back on this page.` : 'They have nothing saved here yet. You can bring them back on this page.',
  };
}
