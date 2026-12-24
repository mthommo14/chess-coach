// "Learn something else": anything that can be taught on a board, found by its name or in one's own words, and a few that
// would suit this player.
import type { LevelName } from '@/api/types';

import { useEncyclopedia, useLessons, usePath, usePlayer, useWalks } from '../../drive/data';
import { useNewestGames } from '../../games';
import { reload } from '../../resource';
import { Failed } from '../../ui';
import { Back } from '../Back';
import { Finder } from '../encyclopedia/Finder';
import { rankOf } from '../encyclopedia/shelf';
import { useFinding } from '../encyclopedia/useFinding';
import { Coming, Entries, Page, Section } from '../Page';
import { noteThing, useThings } from '../things';
import { offersFrom } from './shelf';

/** What is offered from the encyclopedia, by the topics it comes from. */
const SHELVES = [
  { title: 'Openings', topics: ['openings'] },
  { title: 'Endings', topics: ['endgames'] },
  { title: 'Ideas', topics: ['tactics', 'mates', 'strategy'] },
] as const;
/** Two rows of each where two stand beside one another. */
const MOST = 4;

export function AnyLesson() {
  const finding = useFinding();
  const book = useEncyclopedia();
  const others = [useWalks(), usePath(), usePlayer(), useNewestGames(), useLessons()] as const;
  const [walks, path, player, newest, lessons] = others;
  const ready = book.data !== null && others.every((one) => one.data || one.error);
  const level: LevelName | null = player.data?.level.name ?? null;
  const looking = finding.words.trim() !== '';
  const shelves = SHELVES.map(({ title, topics }) => {
    const notes = topics.flatMap((topic) => book.data?.topics.find((one) => one.id === topic)?.notes ?? []);
    const offers = ready && !looking ? offersFrom(notes, { rank: rankOf(level), walks: walks.data ?? [], path: path.data, lessons: lessons.data ?? [], games: newest.data?.games ?? [], most: MOST }) : [];
    return { title, things: offers.map(({ note, detail }) => noteThing(note, 'teach', detail)) };
  }).filter((shelf) => shelf.things.length > 0);
  const found = (looking ? (finding.answer?.data.notes ?? []) : []).map((note) => ({ ...noteThing(note, 'teach'), end: note.has_board ? undefined : 'To read' }));
  const things = [...found, ...shelves.flatMap((shelf) => shelf.things)];
  const { choices, see, under } = useThings('lessons', things, things.find((thing) => thing.sight));
  return (
    <>
      <Back view="lessons">Lessons</Back>
      <Page lead="What would you like to learn?" about="An opening, an ending or an idea.">
        {things.length > 0 ? under : null}
        <Finder finding={finding} label="Say it in your own words" entries={choices(found)} onPoint={see}>
          {ready ? (
            shelves.map(({ title, things: some }) => (
              <Section key={title} title={title}>
                <Entries label={title} entries={choices(some)} onPoint={see} />
              </Section>
            ))
          ) : book.error ? (
            <Failed onRetry={() => reload('encyclopedia')}>{book.error}</Failed>
          ) : (
            <Coming what="entries" count={8} label="Loading what there is to learn" />
          )}
        </Finder>
      </Page>
    </>
  );
}
