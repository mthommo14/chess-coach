import { useEffect } from 'react';

import type { Note } from '@/api/types';

import { Markdown } from '../coach/Markdown';
import { ask, lookAt, showMoves, teach, visit } from '../drive/actions';
import { useEncyclopedia, useNote } from '../drive/data';
import { plural } from '../format';
import { Icon } from '../Icon';
import { reload } from '../resource';
import { noteBoards } from '../store/subjects';
import { newId, useWorkspace } from '../store/workspace';
import { Btn, Failed, Skeleton } from '../ui';
import { Rows, Section } from './Page';

/** The topics, or the note that is open. */
export function EncyclopediaLibrary() {
  const { at } = useWorkspace();
  return at === null ? <Topics /> : <OneNote key={at} id={at} />;
}

function Topics() {
  const { data, error } = useEncyclopedia();
  if (!data) return error ? <Failed onRetry={() => reload('encyclopedia')}>{error}</Failed> : <Skeleton label="Loading the encyclopedia" lines={8} />;
  return (
    <>
      <h1 className="lead">{plural(data.count, 'note')} on the game.</h1>
      {data.topics.map((topic) => (
        <Section key={topic.id} title={topic.title} detail={topic.about}>
          <Rows label={topic.title} rows={topic.notes.map((note) => ({ id: note.id, title: note.title, detail: note.about, onClick: () => visit('encyclopedia', note.id) }))} />
        </Section>
      ))}
    </>
  );
}

function OneNote({ id }: { readonly id: string }) {
  const { data, error } = useNote(id);
  // The board shows the note's own positions while it is open.
  useEffect(() => {
    if (data) lookAt(noteBoards(newId, data));
  }, [data]);
  return (
    <>
      <button type="button" className="return" onClick={() => visit('encyclopedia')}>
        <Icon name="arrow-left" />
        Encyclopedia
      </button>
      {data ? <Article note={data} /> : error ? <Failed onRetry={() => reload(`note:${id}`)}>{error}</Failed> : <Skeleton label="Loading the note" lines={6} />}
    </>
  );
}

function Article({ note }: { readonly note: Note }) {
  const lines = note.boards.map(({ start_fen: start, moves }) => ({ start, moves }));
  return (
    <article>
      <h1 className="lead">{note.title}</h1>
      <Markdown text={note.text} moves={{ lines, at: lines[0] ? { line: lines[0], length: 0 } : null, onMove: ({ start, moves }) => showMoves(start, moves, moves.length) }} />
      <div className="acts">
        {note.boards.length > 0 ? (
          <Btn look="ink" onClick={() => teach({ note: note.id }, note.title)}>
            Teach me this
          </Btn>
        ) : null}
        <Btn onClick={() => ask(`Tell me more about this: ${note.title}`)}>Ask the coach</Btn>
      </div>
      {note.related.length > 0 ? (
        <Section title="Goes with it">
          <Rows label="Goes with it" rows={note.related.map((one) => ({ id: one.id, title: one.title, detail: one.about, onClick: () => visit('encyclopedia', one.id) }))} />
        </Section>
      ) : null}
    </article>
  );
}
