import { useId, useState } from 'react';

import type { Color } from '@/api/types';

import { ask, openLesson, openWalk } from '../drive/actions';
import { useLessons, useWalks } from '../drive/data';
import { useNewestGames } from '../games';
import { Icon } from '../Icon';
import { lessonRequest, toLearn } from '../openingBook';
import { reload } from '../resource';
import { colorName } from '../store/model';
import { Btn, Failed, Row, Seg, SideSquare, Skeleton } from '../ui';

export function OpeningsLibrary() {
  const [making, setMaking] = useState(false);
  const { data, error } = useLessons();
  const walks = useWalks().data?.filter((walk) => walk.status !== 'done') ?? [];
  if (making) return <NewLesson taught={(data ?? []).map((one) => ({ name: one.opening.name, side: one.side }))} onBack={() => setMaking(false)} />;
  return (
    <>
      {walks.length > 0 ? (
        <>
          <h1>Started</h1>
          {walks.map((walk) => (
            <Row key={walk.id} fen={walk.board?.fen} flip={walk.board?.orientation === 'black'} title={walk.title} onClick={() => openWalk(walk.id, walk.title)} />
          ))}
        </>
      ) : null}
      <h1>My lessons</h1>
      {data ? (
        data.length > 0 ? (
          data.map((lesson) => (
            <Row
              key={lesson.id}
              icon="book-open"
              title={lesson.opening.name}
              label={`${lesson.opening.name} as ${colorName(lesson.side)}, ${lesson.drilled_lines} of ${lesson.line_count} lines drilled`}
              extra={colorName(lesson.side)}
              onClick={() => openLesson(lesson)}
            />
          ))
        ) : (
          <p>No lessons yet.</p>
        )
      ) : error ? (
        <Failed onRetry={() => reload('lessons')}>{error}</Failed>
      ) : (
        <Skeleton label="Loading your lessons" lines={3} />
      )}
      <div className="actions">
        <Btn look="outline" icon="plus" onClick={() => setMaking(true)}>
          New lesson
        </Btn>
      </div>
    </>
  );
}

/** Only the opening and the side: the coach writes the rest. */
function NewLesson({ taught, onBack }: { readonly taught: Parameters<typeof toLearn>[1]; readonly onBack: () => void }) {
  const list = useId();
  const offers = toLearn(useNewestGames().data?.games ?? [], taught);
  const [name, setName] = useState('');
  const [side, setSide] = useState<Color>('white');
  const create = () => {
    if (name.trim()) ask(lessonRequest({ name: name.trim(), side }));
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        create();
      }}
    >
      <button type="button" className="return" onClick={onBack}>
        <Icon name="arrow-left" />
        My lessons
      </button>
      <h1>New lesson</h1>
      <label className="field">
        <span>Opening</span>
        <span className="select">
          <input
            type="text"
            list={list}
            value={name}
            maxLength={80}
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
              const known = offers.find((one) => one.name === event.target.value);
              if (known) setSide(known.side);
            }}
          />
          <Icon name="chevron-down" />
        </span>
        <datalist id={list}>
          {offers.map((one) => (
            <option key={one.name} value={one.name} />
          ))}
        </datalist>
      </label>
      <div className="field">
        <span>Side</span>
        <Seg
          label="Side"
          value={side}
          options={[
            { value: 'white', label: <><SideSquare color="white" />White</> },
            { value: 'black', label: <><SideSquare color="black" />Black</> },
          ]}
          onChange={setSide}
        />
      </div>
      <div className="actions">
        <Btn type="submit" look="primary" icon="book-open" disabled={!name.trim()}>
          Ask the coach
        </Btn>
      </div>
    </form>
  );
}
