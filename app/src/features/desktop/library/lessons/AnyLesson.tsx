// "Learn something else": a few things from the encyclopedia that would suit this player, and the way to all the others. In
// one's own words it is asked for in the text box, which is on every page.
import type { LevelName } from '@/api/types';

import { visit } from '../../drive/actions';
import { useEncyclopedia, useLessons, usePath, usePlayer, useWalks } from '../../drive/data';
import { useNewestGames } from '../../games';
import { reload } from '../../resource';
import { Failed } from '../../ui';
import { Back } from '../Back';
import { rankOf } from '../encyclopedia/shelf';
import { Coming, Entries, Page, Rows, Section } from '../Page';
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
  const book = useEncyclopedia();
  const others = [useWalks(), usePath(), usePlayer(), useNewestGames(), useLessons()] as const;
  const [walks, path, player, newest, lessons] = others;
  const ready = book.data !== null && others.every((one) => one.data || one.error);
  const level: LevelName | null = player.data?.level.name ?? null;
  const topicsOf = (ids: readonly string[]) => ids.flatMap((id) => book.data?.topics.find((one) => one.id === id) ?? []);
  const shelves = SHELVES.map(({ title, topics }) => {
    const notes = topicsOf(topics).flatMap((topic) => topic.notes);
    const offers = ready ? offersFrom(notes, { rank: rankOf(level), walks: walks.data ?? [], path: path.data, lessons: lessons.data ?? [], games: newest.data?.games ?? [], most: MOST }) : [];
    return { title, things: offers.map(({ note, detail }) => noteThing(note, 'teach', detail)) };
  }).filter((shelf) => shelf.things.length > 0);
  const things = shelves.flatMap((shelf) => shelf.things);
  const { choices, see, under } = useThings('lessons', things, things.find((thing) => thing.sight));
  return (
    <>
      <Back view="lessons">Lessons</Back>
      <Page lead="What would you like to learn?" about="Pick something, or say it below.">
        {things.length > 0 ? under : null}
        {ready ? (
          <>
            {shelves.map(({ title, things: some }) => (
              <Section key={title} title={title}>
                <Entries label={title} entries={choices(some)} onPoint={see} />
              </Section>
            ))}
            <Section title="Everything else">
              <Rows
                label="Everything else"
                rows={topicsOf(SHELVES.flatMap(({ topics }) => topics)).map(({ id, title, about, notes }) => ({ id, title, detail: about, end: notes.length, onClick: () => visit('encyclopedia', id) }))}
              />
            </Section>
          </>
        ) : book.error ? (
          <Failed onRetry={() => reload('encyclopedia')}>{book.error}</Failed>
        ) : (
          <Coming what="entries" count={8} label="Loading what there is to learn" />
        )}
      </Page>
    </>
  );
}
