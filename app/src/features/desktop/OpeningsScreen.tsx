import { useRef, useState } from 'react';

import { api } from '@/api/client';
import type { Color, LessonSummary } from '@/api/types';

import { useAsk } from './ask';
import { Catalog, Diagram } from './Catalog';
import { firstSentences, plural, tallyText, whenText } from './format';
import { openingPosition } from './lessonModel';
import { mostMet, others, type MetOpening, type Opening } from './openingBook';
import { reload, useResource } from './resource';
import { navigate } from './route';
import { Bits, Blank, Btn, Choice, Skeleton } from './ui';

/** The end of a lesson's title that says whose opening it is. */
const SIDE = / for (?:White|Black)$/;

const SIDE_NAME = { white: 'White', black: 'Black' } as const;
const SIDES = [
  { value: 'white', label: 'As White' },
  { value: 'black', label: 'As Black' },
] as const satisfies readonly { value: Color; label: string }[];
/** How many games the first row is counted over: as many as the API gives at once. */
const GAMES = 100;

export function OpeningsScreen() {
  const lessons = useResource('lessons', () => api.lessons());
  const games = useResource('games:search', () => api.games({ limit: GAMES }));
  const [name, setName] = useState('');
  const [side, setSide] = useState<Color>('white');
  const met = mostMet(games.data?.games ?? []);
  const taught = (lessons.data ?? []).map((lesson) => lesson.title.replace(SIDE, ''));
  const choose = (one: Opening) => {
    setName(one.name);
    setSide(one.side);
  };
  const row = (openings: readonly (Opening | MetOpening)[]) => (
    <div className="books">
      {openings.map((one) => (
        <button key={`${one.side} ${one.name}`} type="button" title={'games' in one ? tallyText(one.games) : undefined} aria-pressed={name === one.name && side === one.side} onClick={() => choose(one)}>
          <Diagram fen={one.fen} lastMove={one.lastMove} orientation={one.side} />
          <span>{one.name}</span>
          <small>
            As {SIDE_NAME[one.side]}
            {'games' in one ? `: won ${one.games.filter((game) => game.outcome === 'won').length} of ${one.games.length}` : null}
          </small>
        </button>
      ))}
    </div>
  );
  const list = lessons.data;
  // The newest lesson with a line still to drill, or the newest.
  const current = list?.find((lesson) => lesson.drilled_lines < lesson.line_count) ?? list?.[0];
  return (
    <Catalog title="Openings" detail={list && list.length > 0 ? plural(list.length, 'lesson') : null} dockTitle="Learn an opening" dock={<LearnOne name={name} setName={setName} side={side} setSide={setSide} />}>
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
      {games.data || games.error ? (
        <>
          {met.length > 0 ? (
            <section className="group">
              <div className="row">
                <h3>The openings you meet most</h3>
                <small>In your last {plural(games.data!.games.length, 'rapid game')}</small>
              </div>
              {row(met)}
            </section>
          ) : null}
          <section className="group">
            <h3>{met.length > 0 ? 'Or choose another' : 'Choose an opening'}</h3>
            {row(others(met, taught))}
          </section>
        </>
      ) : (
        <section className="group" role="status" aria-label="Loading the openings">
          <div className="books">
            {[0, 1, 2, 3].map((one) => (
              <Diagram key={one} />
            ))}
          </div>
        </section>
      )}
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

function LearnOne(props: { readonly name: string; readonly setName: (name: string) => void; readonly side: Color; readonly setSide: (side: Color) => void }) {
  const { name, setName, side, setSide } = props;
  const { ask: askCoach } = useAsk();
  const field = useRef<HTMLInputElement>(null);
  const ask = () => {
    askCoach(`Teach me the ${name.trim().replace(/^the /i, '')} as ${SIDE_NAME[side]}.`);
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
          Which opening do you want to learn?
        </label>
        <input ref={field} id="opening" type="text" value={name} maxLength={80} placeholder="Type a name or pick one on the left" autoComplete="off" onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="field">
        <Choice label="The side you play" value={side} options={SIDES} onChange={setSide} />
      </div>
      <Btn look="outline" icon="message-circle" type="submit">
        Ask the coach
      </Btn>
      <p className="help">A lesson takes a minute or two to make. You see the question before it is sent.</p>
    </form>
  );
}
