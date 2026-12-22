import { Chess } from 'chess.js';
import { useRef, useState } from 'react';

import { api } from '@/api/client';
import type { LessonSummary } from '@/api/types';
import { useChat } from '@/features/chat/ChatProvider';

import { Catalog, Diagram } from './Catalog';
import { focusComposer } from './focus';
import { firstSentences, plural, whenText } from './format';
import { openingPosition } from './lessonModel';
import { reload, useResource } from './resource';
import { navigate } from './route';
import { showToast } from './toast';
import { Blank, Btn, Choice, Skeleton } from './ui';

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
        <Blank alert title="Couldn’t load your lessons" detail={lessons.error} action={<Btn look="primary" onClick={() => reload('lessons')}>Try again</Btn>} />
      ) : !list ? (
        <div className="feature opening" role="status" aria-label="Loading your lessons">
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
      <h3 className="ideas-title">Choose an opening</h3>
      <div className="ideas">
        {IDEAS.map((one) => (
          <button key={one.name} type="button" aria-pressed={name === one.name} onClick={() => setName(one.name)}>
            <Diagram fen={one.fen} lastMove={one.lastMove} />
            <b>{one.name}</b>
          </button>
        ))}
      </div>
    </Catalog>
  );
}

const linesText = (lesson: LessonSummary) => (lesson.drilled_lines === 0 ? plural(lesson.line_count, 'line') : `${lesson.drilled_lines} of ${lesson.line_count} lines drilled`);

function LessonFacts({ lesson }: { readonly lesson: LessonSummary }) {
  return (
    <small className="bits">
      <span>{lesson.side === 'white' ? 'White' : 'Black'}</span>
      <span>{lesson.opening.eco}</span>
      <span>{whenText(lesson.created_at)}</span>
    </small>
  );
}

function CurrentLesson({ lesson }: { readonly lesson: LessonSummary }) {
  // The list leaves out the moves and the introduction; the lesson has both.
  const { data } = useResource(`lesson:${lesson.id}`, () => api.lesson(lesson.id));
  const position = data ? openingPosition(data) : null;
  return (
    <div className="feature opening">
      <Diagram fen={position?.fen} lastMove={position?.lastMove} orientation={lesson.side} />
      <div>
        <LessonFacts lesson={lesson} />
        <h2>{lesson.title}</h2>
        <p className="muted">{data ? firstSentences(data.intro, 2) : lesson.opening.name}</p>
        <p className="muted">{linesText(lesson)}</p>
        <Btn look="primary" onClick={() => navigate({ view: 'lesson', lesson: lesson.id })}>
          {lesson.drilled_lines === 0 ? 'Start lesson' : 'Continue lesson'}
        </Btn>
      </div>
    </div>
  );
}

function LessonRow({ lesson }: { readonly lesson: LessonSummary }) {
  return (
    <button type="button" className="set-row lesson-row" onClick={() => navigate({ view: 'lesson', lesson: lesson.id })}>
      <span className="set-text">
        <b>{lesson.title}</b>
        <span>{linesText(lesson)}</span>
        <LessonFacts lesson={lesson} />
      </span>
      <b className="set-action">{lesson.drilled_lines === 0 ? 'Start' : 'Continue'}</b>
    </button>
  );
}

function LearnOne({ name, setName }: { readonly name: string; readonly setName: (name: string) => void }) {
  const chat = useChat();
  const field = useRef<HTMLInputElement>(null);
  const [side, setSide] = useState<'White' | 'Black'>('White');
  const ask = () => {
    if (chat.draft.trim()) {
      showToast('Send or clear your draft in Coach first.', 'error');
      return;
    }
    chat.setDraft(`Teach me the ${name.trim().replace(/^the /i, '')} as ${side}.`);
    navigate({ view: 'coach' });
    focusComposer();
  };
  return (
    <form
      className="dock-body stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) ask();
        else field.current?.focus();
      }}
    >
      <div className="field">
        <label htmlFor="opening">Opening</label>
        <input ref={field} id="opening" className="text" type="text" value={name} maxLength={80} placeholder="Type an opening or choose one" autoComplete="off" onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="field">
        <span className="field-label">You play</span>
        <Choice label="You play" value={side} options={SIDES} onChange={setSide} />
      </div>
      <Btn type="submit">Write the request</Btn>
      <small>You can check the message in Coach before you send it. Building a lesson takes a minute or two.</small>
    </form>
  );
}
