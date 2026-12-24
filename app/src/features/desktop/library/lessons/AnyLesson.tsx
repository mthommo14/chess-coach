// "Teach me something else": anything that can be taught on a board, found by its name or in one's own words, and a few
// that would suit this player.
import type { LevelName } from '@/api/types';

import { teach, visit } from '../../drive/actions';
import { useEncyclopedia, useLessons, usePath, usePlayer, useWalks } from '../../drive/data';
import { useNewestGames } from '../../games';
import { reload } from '../../resource';
import { Failed, Skeleton } from '../../ui';
import { Back } from '../Back';
import { Finder } from '../encyclopedia/Finder';
import { rankOf } from '../encyclopedia/shelf';
import { useFinding } from '../encyclopedia/useFinding';
import { Page, Rows, Section } from '../Page';
import { noteSight, useSight } from '../sight';
import { offersFrom, type Offer } from './shelf';

/** What is offered from the encyclopedia, by the topics it comes from. */
const SHELVES = [
  { title: 'Openings', topics: ['openings'] },
  { title: 'Endings', topics: ['endgames'] },
  { title: 'Ideas', topics: ['tactics', 'mates', 'strategy'] },
] as const;

export function AnyLesson() {
  const finding = useFinding();
  const book = useEncyclopedia();
  const others = [useWalks(), usePath(), usePlayer(), useNewestGames(), useLessons()] as const;
  const [walks, path, player, newest, lessons] = others;
  const ready = book.data !== null && others.every((one) => one.data || one.error);
  const level: LevelName | null = player.data?.level.name ?? null;
  const shelves = SHELVES.map(({ title, topics }) => {
    const notes = topics.flatMap((topic) => book.data?.topics.find((one) => one.id === topic)?.notes ?? []);
    return { title, offers: ready ? offersFrom(notes, { rank: rankOf(level), walks: walks.data ?? [], path: path.data, lessons: lessons.data ?? [], games: newest.data?.games ?? [] }) : [] };
  });
  // What was found first, and before anything is typed the first that is offered.
  const first = finding.answer ? finding.answer.data.notes.find((note) => note.has_board) : shelves.find((one) => one.offers.length > 0)?.offers[0]?.note;
  const { shown, point } = useSight('lessons', first ? noteSight(first.id) : null);
  const pointAt = ({ id, has_board }: Offer['note']) => {
    if (has_board) void point(noteSight(id));
  };
  return (
    <>
      <Back view="lessons">Lessons</Back>
      <Page lead="What would you like to learn?" about="An opening, an ending or an idea. Say it in your own words.">
        <Finder
          finding={finding}
          label="Find something to learn"
          endOf={(note) => (note.has_board ? undefined : 'To read')}
          shown={shown}
          onPoint={pointAt}
          onNote={(note) => (note.has_board ? teach({ note: note.id }, note.title) : visit('encyclopedia', note.id))}
        />
        {finding.words.trim() ? null : ready ? (
          shelves.map(({ title, offers }) =>
            offers.length > 0 ? (
              <Section key={title} title={title}>
                <Rows
                  label={title}
                  rows={offers.map(({ note, detail }) => ({ id: note.id, title: note.title, detail, current: note.id === shown, onClick: () => teach({ note: note.id }, note.title) }))}
                  onPoint={(id) => pointAt(offers.find((one) => one.note.id === id)!.note)}
                />
              </Section>
            ) : null,
          )
        ) : book.error ? (
          <Failed onRetry={() => reload('encyclopedia')}>{book.error}</Failed>
        ) : (
          <Skeleton label="Loading what there is to learn" rows={6} />
        )}
      </Page>
    </>
  );
}
