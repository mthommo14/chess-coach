import { Chess } from 'chess.js';
import { useRef, useState } from 'react';

import { api } from '@/api/client';
import type { LessonSummary } from '@/api/types';

import { useAsk } from './ask';
import { Catalog, Diagram } from './Catalog';
import { firstSentences, plural, whenText } from './format';
import { openingPosition } from './lessonModel';
import { reload, useResource } from './resource';
import { navigate } from './route';
import { Bits, Blank, Btn, Choice, Skeleton } from './ui';

/** The end of a lesson's title that says whose opening it is. */
const SIDE = / for (?:White|Black)$/;

const SIDES = [
  { value: 'White', label: 'White' },
  { value: 'Black', label: 'Black' },
] as const;
const IDEAS = [
  idea('Vienna Gambit', 'e4 e5 Nc3 Nf6 f4'),
  idea('Scotch Game', 'e4 e5 Nf3 Nc6 d4'),
  idea('Caro-Kann Defense', 'e4 c6 d4 d5'),
  idea('London System', 'd4 d5 Nf3 Nf6 Bf4'),
];

function idea(name: string, moves: string) {
  const board = new Chess();
  const last = moves.split(' ').map((san) => board.move(san)).at(-1)!;
  return { name, fen: board.fen(), lastMove: { from: last.from, to: last.to } };
}

export function OpeningsScreen() {
  const lessons = useResource('lessons', () => api.lessons());
  const [name, setName] = useState('');
  const list = lessons.data;
  // The newest lesson with a line still to drill, or the newest.
  const current = list?.find((lesson) => lesson.drilled_lines < lesson.line_count) ?? list?.[0];
  return (
    <Catalog title="Openings" detail={list && list.length > 0 ? plural(list.length, 'lesson') : null} dockTitle="Learn an opening" dock={<LearnOne name={name} setName={setName} />}>
      {lessons.error && !list ? (
        <Blank alert title="Couldn’t load your lessons" detail={lessons.error} action={<Btn look="outline" icon="rotate-ccw" onClick={() => reload('lessons')}>Try again</Btn>} />
      ) : !list ? (
        <div className="feature" role="status" aria-label="Loading your lessons">
          <Diagram />
          <Skeleton lines={5} width="80%" />
        </div>
      ) : current ? (
        <CurrentLesson lesson={current} />
      ) : (
        <Blank title="No lessons yet" detail="Choose an opening and the coach builds a lesson on it." />
      )}
      {list?.filter((lesson) => lesson !== current).map((lesson) => (
        <LessonRow key={lesson.id} lesson={lesson} />
      ))}
      <section className="group">
        <h3>Choose an opening</h3>
        <div className="books">
          {IDEAS.map((one) => (
            <button key={one.name} type="button" aria-pressed={name === one.name} onClick={() => setName(one.name)}>
              <Diagram fen={one.fen} lastMove={one.lastMove} />
              <span>{one.name}</span>
            </button>
          ))}
        </div>
      </section>
    </Catalog>
  );
}

const linesText = (lesson: LessonSummary) => (lesson.drilled_lines === 0 ? plural(lesson.line_count, 'line') : `${lesson.drilled_lines} of ${lesson.line_count} lines drilled`);

function LessonFacts({ lesson }: { readonly lesson: LessonSummary }) {
  return (
    <Bits>
      <span>{lesson.side === 'white' ? 'White' : 'Black'}</span>
      <span>{lesson.opening.eco}</span>
      <span>{whenText(lesson.created_at)}</span>
    </Bits>
  );
}

function CurrentLesson({ lesson }: { readonly lesson: LessonSummary }) {
  // The list leaves out the moves and the introduction; the lesson has both.
  const { data } = useResource(`lesson:${lesson.id}`, () => api.lesson(lesson.id));
  const position = data ? openingPosition(data) : null;
  return (
    <div className="feature">
      <Diagram fen={position?.fen} lastMove={position?.lastMove} orientation={lesson.side} />
      <div>
        <LessonFacts lesson={lesson} />
        <h2>
          {lesson.title.replace(SIDE, '')}
          <span className="muted">{SIDE.exec(lesson.title)?.[0]}</span>
        </h2>
        <p>{data ? firstSentences(data.intro, 2) : lesson.opening.name}</p>
        <small>{linesText(lesson)}</small>
        <Btn look="primary" icon="book-open" onClick={() => navigate({ view: 'lesson', lesson: lesson.id })}>
          {lesson.drilled_lines === 0 ? 'Start lesson' : 'Continue lesson'}
        </Btn>
      </div>
    </div>
  );
}

function LessonRow({ lesson }: { readonly lesson: LessonSummary }) {
  return (
    <button type="button" className="set-row" onClick={() => navigate({ view: 'lesson', lesson: lesson.id })}>
      <span className="grow">
        <LessonFacts lesson={lesson} />
        <b>{lesson.title}</b>
        <span className="about-set">{linesText(lesson)}</span>
      </span>
      <span className="set-action">{lesson.drilled_lines === 0 ? 'Start' : 'Continue'}</span>
    </button>
  );
}

function LearnOne({ name, setName }: { readonly name: string; readonly setName: (name: string) => void }) {
  const { ask: askCoach } = useAsk();
  const field = useRef<HTMLInputElement>(null);
  const [side, setSide] = useState<'White' | 'Black'>('White');
  const ask = () => {
    askCoach(`Teach me the ${name.trim().replace(/^the /i, '')} as ${side}.`);
  };
  return (
    <form
      className="panel"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) ask();
        else field.current?.focus();
      }}
    >
      <div className="field">
        <label className="field-label" htmlFor="opening">
          Opening
        </label>
        <input ref={field} id="opening" type="text" value={name} maxLength={80} placeholder="Type an opening or choose one" autoComplete="off" onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="field">
        <span className="field-label">You play</span>
        <Choice label="You play" value={side} options={SIDES} onChange={setSide} />
      </div>
      <Btn look="outline" icon="square-pen" type="submit">
        Write the request
      </Btn>
      <p className="help">You can check the message in Coach before you send it. A lesson takes a minute or two.</p>
    </form>
  );
}
