// The encyclopedia. Its topics stand at the left on every page of it, and at the right what is open: what it has for this
// player, one topic, or one note. Looking something up goes across all of it, from wherever one is.
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { Encyclopedia as Book, NoteSummary } from '@/api/types';

import { visit } from '../drive/actions';
import { useEncyclopedia, usePath, usePlayer } from '../drive/data';
import { useNewestGames } from '../games';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { Failed } from '../ui';
import { useArrival } from './arrive';
import { Finder } from './encyclopedia/Finder';
import { startsWith } from './encyclopedia/mine';
import { OneNote } from './encyclopedia/OneNote';
import { groupsOf, rankOf } from './encyclopedia/shelf';
import { NOTHING, useFinding, type Finding } from './encyclopedia/useFinding';
import { Coming, Entries, Page, Rows, Section, WithContents } from './Page';
import { noteThing, useThings } from './things';

/** What was looked up, and the place it was looked up from. */
interface Looked extends Finding {
  readonly at: string | null;
}
/** What was looked up last is still there on the way back from what was found. */
let last: Looked = { ...NOTHING, at: null };
const keep = (looked: Looked) => {
  last = looked;
};

/** What a new visit begins with. "?castle" comes from somebody who has typed it somewhere else. */
function firstOf(at: string | null): Looked {
  const asked = at?.startsWith('?') ? at.slice(1) : null;
  return asked === null || asked === last.words ? { ...last, at: asked === null ? last.at : at } : { words: asked, answer: null, at };
}

/** `at` is nothing, "?words to look up", "topic" or "topic/note". */
export function Encyclopedia() {
  const { at } = useWorkspace();
  const place = useRef<HTMLDivElement>(null);
  const asked = at?.startsWith('?') ? at.slice(1) : null;
  const arrival = useArrival(asked === null ? at : null, place);
  const [first] = useState(() => firstOf(at));
  const { type, ...finding } = useFinding(first);
  const { words, answer } = finding;
  /** The place whose page shows what was found. */
  const [from, setFrom] = useState(first.at);
  /** Somebody who looked a note up goes back to what was found, and not to its topic. */
  const [lookedUp, setLookedUp] = useState(false);
  useEffect(() => keep({ words, answer, at: from }), [words, answer, from]);
  // Somebody can ask from somewhere else while the page is open.
  const [seen, setSeen] = useState(at);
  if (seen !== at) {
    setSeen(at);
    if (asked !== null) setFrom(at);
  }
  const look = useEffectEvent((typed: string) => {
    if (typed !== words) type(typed);
  });
  useEffect(() => {
    if (asked !== null) look(asked);
  }, [asked]);

  const { data, error } = useEncyclopedia();
  const note = at !== null && asked === null && at.includes('/');
  const topic = asked === null && at !== null ? at.split('/')[0]! : null;
  const here = from === at ? words : '';
  const open = (id: string | null) => {
    type('');
    visit('encyclopedia', id);
  };
  return (
    <div ref={place} className={note ? 'encyclopedia reading' : 'encyclopedia'} {...arrival}>
      <WithContents
        label="Topics"
        chapters={[
          { id: 'start', title: 'For you', current: topic === null && here.trim() === '', onClick: () => open(null) },
          ...(data?.topics ?? []).map(({ id, title, notes }) => ({ id, title, count: notes.length, current: topic === id && here.trim() === '', onClick: () => open(id) })),
        ]}
      >
        {note ? (
          <OneNote key={at} id={at} back={lookedUp && words.trim() ? from : undefined} />
        ) : (
          <Browse
            key={at}
            book={data}
            error={error}
            topic={topic}
            finding={{
              ...finding,
              words: here,
              type: (typed) => {
                setFrom(at);
                type(typed);
              },
            }}
            onNote={(id) => {
              setLookedUp(here.trim() !== '');
              visit('encyclopedia', id);
            }}
          />
        )}
      </WithContents>
    </div>
  );
}

const DAY_MS = 86_400_000;

function Browse({ book, error, topic: id, finding, onNote }: {
  readonly book: Book | null;
  readonly error: string | null;
  readonly topic: string | null;
  readonly finding: Parameters<typeof Finder>[0]['finding'];
  readonly onNote: (id: string) => void;
}) {
  const others = [usePlayer(), usePath(), useNewestGames()] as const;
  const [player, path, newest] = others;
  const [day] = useState(() => Math.floor(Date.now() / DAY_MS));
  const topic = book?.topics.find((one) => one.id === id);
  // What stands first depends on all of them, so nothing is drawn that would move when the last one comes.
  const ready = book !== null && (id !== null || others.every((one) => one.data || one.error));
  const looking = finding.words.trim() !== '';

  const thingOf = (note: NoteSummary, detail?: string) => {
    const thing = noteThing(note, 'read', detail);
    return { ...thing, act: { ...thing.act, run: () => onNote(note.id) } };
  };
  const found = (looking ? (finding.answer?.data.notes ?? []) : []).map((note) => thingOf(note));
  const groups = !ready || looking ? [] : topic ? groupsOf(topic.notes).map(({ title, notes }) => ({ title, things: notes.map((note) => thingOf(note)) })) : id === null ? startsWith(book.topics, { path: path.data, games: (newest.data?.games ?? []).filter((game) => game.yours), rank: rankOf(player.data?.level.name ?? null), day }).map(({ title, offers }) => ({ title, things: offers.map(({ note, detail }) => thingOf(note, detail)) })) : [];
  // A note can stand in two parts of the start, and is the same thing in both.
  const things = [...found, ...groups.flatMap((group) => group.things)];
  const { choices, see, under } = useThings('encyclopedia', things, things.find((thing) => thing.sight) ?? (ready && !looking ? null : undefined));

  return (
    <Page name={id === null ? 'Encyclopedia' : undefined} lead={id === null ? undefined : (topic?.title ?? 'A topic')}>
      {things.length > 0 ? under : null}
      <Finder finding={finding} label={book ? `Search ${book.count} notes in your own words` : 'Search in your own words'} examples={id === null} onOut={id === null ? null : () => visit('encyclopedia')} entries={choices(found)} onPoint={see}>
        {!ready && !error ? (
          <Coming what="entries" count={10} label={id === null ? 'Loading the encyclopedia' : 'Loading the topic'} />
        ) : !book ? (
          <Failed onRetry={() => reload('encyclopedia')}>{error}</Failed>
        ) : id !== null && !topic ? (
          <p>There is no such topic.</p>
        ) : (
          <>
            {topic ? <p className="about">{topic.about}</p> : null}
            {groups.map(({ title, things: some }) =>
              groups.length === 1 ? (
                <div key={title} className="alone"><Entries label={topic?.title ?? title} entries={choices(some)} onPoint={see} /></div>
              ) : (
                <Section key={title} title={title}>
                  <Entries label={title} entries={choices(some)} onPoint={see} />
                </Section>
              ),
            )}
            {topic ? null : <Everything topics={book.topics} />}
          </>
        )}
      </Finder>
    </Page>
  );
}

/** What the contents at the left say, in full. A page with room for those does not need it. */
const Everything = ({ topics }: Pick<Book, 'topics'>) => (
  <div className="all-topics">
    <Section title="Everything">
      <Rows label="Everything" rows={topics.map(({ id, title, about, notes }) => ({ id, title, detail: about, end: notes.length, onClick: () => visit('encyclopedia', id) }))} />
    </Section>
  </div>
);
