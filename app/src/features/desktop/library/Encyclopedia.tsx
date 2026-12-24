// The encyclopedia: looking something up in one's own words, its topics, one topic, and one note. The board beside it
// shows what a note is about.
import '../styles/lessons.css';
import '../styles/encyclopedia.css';

import { useEffect, useRef, useState } from 'react';

import type { Encyclopedia as Book, NoteSummary } from '@/api/types';

import { visit } from '../drive/actions';
import { useEncyclopedia, usePlayer } from '../drive/data';
import { plural } from '../format';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { Failed, Skeleton } from '../ui';
import { useArrival } from './arrive';
import { Back } from './Back';
import { Finder } from './encyclopedia/Finder';
import { OneNote } from './encyclopedia/OneNote';
import { levelWord, rankOf, suits } from './encyclopedia/shelf';
import { Topics } from './encyclopedia/Topics';
import { NOTHING, useFinding, type Finding } from './encyclopedia/useFinding';
import { Page, Rows } from './Page';
import { noteSight, useSight } from './sight';

/** `at` is nothing, "?words to look up", "topic" or "topic/note". */
export function Encyclopedia() {
  const { at } = useWorkspace();
  const place = useRef<HTMLDivElement>(null);
  const search = at === null || at.startsWith('?');
  const arrival = useArrival(search ? null : at, place);
  /** Somebody who looked a note up goes back to what was found, and not to its topic. */
  const [lookedUp, setLookedUp] = useState(false);
  const openFrom = (search: boolean) => (note: NoteSummary) => {
    setLookedUp(search);
    visit('encyclopedia', note.id);
  };
  return (
    <div ref={place} className="encyclopedia" {...arrival}>
      {search ? <Start key={at} asked={at?.slice(1) ?? null} onNote={openFrom(true)} /> : at.includes('/') ? <OneNote key={at} id={at} lookedUp={lookedUp} /> : <OneTopic key={at} id={at} onNote={openFrom(false)} />}
    </div>
  );
}

/** What was looked up last is still there on the way back from what was found. */
let last: Finding = NOTHING;
const keep = (finding: Finding) => {
  last = finding;
};

const firstOnBoard = (notes: readonly NoteSummary[]) => notes.find((note) => note.has_board);

type OnNote = { readonly onNote: (note: NoteSummary) => void };

function Start({ asked, onNote }: OnNote & { readonly asked: string | null }) {
  const { data, error } = useEncyclopedia();
  const finding = useFinding(asked === null || asked === last.words ? last : { words: asked, answer: null });
  const { words, answer } = finding;
  useEffect(() => keep({ words, answer }), [words, answer]);
  const player = usePlayer();
  const rank = rankOf(player.data?.level.name ?? null);
  const suited = player.data || player.error ? data?.topics.flatMap((topic) => topic.notes).filter((note) => suits(note.level, rank) === 0) : [];
  const first = firstOnBoard(answer?.data.notes ?? suited ?? []);
  const { shown, point } = useSight('encyclopedia', first ? noteSight(first.id) : null);
  const topicOf = (note: NoteSummary) => data?.topics.find((topic) => topic.id === note.topic)?.title;
  return (
    <Page lead={data ? `${plural(data.count, 'note')} on the game.` : 'Encyclopedia'} about="Say it in your own words. You do not need the chess word for it.">
      <Finder
        finding={finding}
        label="Look something up"
        endOf={topicOf}
        shown={shown}
        onPoint={(note) => {
          if (note.has_board) void point(noteSight(note.id));
        }}
        onNote={onNote}
      />
      {words.trim() ? null : data ? <Topics topics={data.topics} /> : error ? <Failed onRetry={() => reload('encyclopedia')}>{error}</Failed> : <Skeleton label="Loading the encyclopedia" rows={8} />}
    </Page>
  );
}

function OneTopic({ id, onNote }: OnNote & { readonly id: string }) {
  const { data, error } = useEncyclopedia();
  const topic = data?.topics.find((one) => one.id === id);
  return (
    <>
      <Back view="encyclopedia">Encyclopedia</Back>
      {topic ? (
        <Notes topic={topic} onNote={onNote} />
      ) : (
        <Page lead="A topic">{data ? <p>There is no such topic.</p> : error ? <Failed onRetry={() => reload('encyclopedia')}>{error}</Failed> : <Skeleton label="Loading the topic" rows={8} />}</Page>
      )}
    </>
  );
}

function Notes({ topic: { title, about, notes }, onNote }: OnNote & { readonly topic: Book['topics'][number] }) {
  const rank = rankOf(usePlayer().data?.level.name ?? null);
  const first = firstOnBoard(notes);
  const { shown, point } = useSight('encyclopedia', first ? noteSight(first.id) : null);
  return (
    <Page lead={title} about={about}>
      <div className="notes">
        <Rows
          label={title}
          rows={notes.map((note) => ({ id: note.id, title: note.title, detail: note.about, end: levelWord(note.level, rank), current: note.id === shown, onClick: () => onNote(note) }))}
          onPoint={(id) => {
            if (notes.find((note) => note.id === id)?.has_board) void point(noteSight(id));
          }}
        />
      </div>
    </Page>
  );
}
