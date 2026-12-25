// What of the encyclopedia is about this player: the openings they meet, what their path is at, and for each note where it
// was seen in their games. Pure.
import type { Encyclopedia, GameSummary, Note, NoteSummary, Path } from '@/api/types';

import { plural } from '../../format';
import { gamesWith, metIn, type Offer } from '../lessons/shelf';
import { suits, type PlayerRank } from './shelf';

type Topics = Encyclopedia['topics'];

/** Once can be chance. */
const HABIT = 2;
/** Two rows where two stand beside one another. */
const MOST = 4;

export interface Start {
  readonly title: string;
  readonly offers: readonly Offer[];
}

/**
 * What the page begins with, from what the player needs to what they may like. `day` counts the days, so that another
 * game stands there tomorrow.
 */
export function startsWith(topics: Topics, { path, games, rank, day }: { readonly path: Pick<Path, 'steps' | 'level'> | null; readonly games: readonly Pick<GameSummary, 'opening'>[]; readonly rank: PlayerRank; readonly day: number }): readonly Start[] {
  const notesOf = (id: string) => topics.find((topic) => topic.id === id)?.notes ?? [];
  const about = (note: NoteSummary): Offer => ({ note, detail: note.about });
  const byId = new Map(topics.flatMap((topic) => topic.notes.map((note) => [note.id, note] as const)));

  const first = path?.level === 'new' || (rank < 2 && games.length === 0) ? notesOf('first-steps') : [];
  const met = notesOf('openings')
    .map((note) => ({ note, count: metIn(note.title, games) }))
    .filter(({ count }) => count >= HABIT)
    .sort((a, b) => b.count - a.count);
  const openings = met.slice(0, MOST);
  const above = new Set([...first, ...openings.map(({ note }) => note)].map(({ id }) => id));
  // The path is at its first step that is not known, and each note stands on the page once. Of what comes soon, those that
  // can be told by a board come first.
  const ahead = new Set((path?.steps ?? []).filter((step) => step.state !== 'known' && !step.skipped).flatMap((step) => step.notes.map(({ id }) => id)));
  const soon = [...ahead].map((id) => byId.get(id)).filter((note) => note !== undefined).filter(({ id }) => !above.has(id)).slice(0, MOST * 2);
  const learning = [...soon.filter((note) => note.board), ...soon.filter((note) => !note.board)];
  const famous = notesOf('games').filter((note) => note.board);
  const suited = [...famous].sort((a, b) => suits(a.level, rank) - suits(b.level, rank)).slice(0, MOST * 3);
  const from = suited.length > 0 ? (day * MOST) % suited.length : 0;
  return [
    { title: 'From the very beginning', offers: first.map(about) },
    { title: 'Openings you meet', offers: openings.map(({ note, count }) => ({ note, detail: `In ${count} of your last ${plural(games.length, 'game')}` })) },
    { title: 'For your path', offers: learning.slice(0, MOST).map(about) },
    { title: 'Games to play through', offers: [...suited.slice(from), ...suited.slice(0, from)].slice(0, MOST).map(about) },
  ].filter((one) => one.offers.length > 0);
}

export interface Seen<Game> {
  /** What is true about it, in one sentence. */
  readonly says: string;
  /** The newest of the games, where it is known which they are. */
  readonly games: readonly Game[];
  /** The step of the path it is told by. */
  readonly step: string | null;
}

/** "5 won, 1 drawn and 4 lost" */
function howTheyWent(games: readonly Pick<GameSummary, 'outcome'>[]): string {
  const count = (outcome: GameSummary['outcome']) => games.filter((game) => game.outcome === outcome).length;
  const parts = [[count('won'), 'won'], [count('drew'), 'drawn'], [count('lost'), 'lost']].filter(([many]) => many !== 0).map(([many, how]) => `${many} ${how}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join('');
}

/** How often the player met what a note is about: an opening by its name, and all else by the reason their path gives for it. */
export function seenIn<Game extends Pick<GameSummary, 'opening' | 'outcome' | 'yours'>>({ id, topic, title }: Pick<Note, 'id' | 'topic' | 'title'>, games: readonly Game[], path: Pick<Path, 'steps'> | null): Seen<Game> | null {
  const mine = games.filter((game) => game.yours);
  if (topic === 'openings') {
    const met = gamesWith(title, mine);
    if (met.length > 0) return { says: `In ${met.length} of your last ${plural(mine.length, 'game')}: ${howTheyWent(met)}.`, games: met.slice(0, 3), step: null };
  }
  const step = path?.steps.find((one) => /^\d+ of your last \d+/.test(one.why) && one.notes.some((note) => note.id === id));
  return step ? { says: step.why, games: [], step: step.id } : null;
}
