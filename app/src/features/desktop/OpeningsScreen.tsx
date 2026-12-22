import { useRef, useState } from 'react';

import { api } from '@/api/client';
import type { LessonSummary } from '@/api/types';
import { useChat } from '@/features/chat/ChatProvider';

import { focusComposer } from './focus';
import { plural, whenText } from './format';
import { reload, useResource } from './resource';
import { navigate } from './route';
import { showToast } from './toast';
import { Blank, Btn, Choice, Meter, PageHead, Skeleton } from './ui';

const SIDES = [
  { value: 'White', label: 'White' },
  { value: 'Black', label: 'Black' },
] as const;
const IDEAS = ['Vienna Gambit', 'Scotch Game', 'Caro-Kann Defense', 'London System'];

export function OpeningsScreen() {
  const lessons = useResource('lessons', () => api.lessons());
  const list = lessons.data ?? [];
  return (
    <div className="page">
      <PageHead title="Openings" detail="Lessons built from the opening book, Stockfish and your own games." />
      <div className="split">
        <div className="box">
          <div className="box-head">
            <h2>Your lessons</h2>
            {lessons.data ? <span className="small">{plural(list.length, 'lesson')}</span> : null}
          </div>
          {lessons.error && !lessons.data ? (
            <Blank alert title="Couldn’t load your lessons" detail={lessons.error} action={<Btn look="primary" icon="refresh" onClick={() => reload('lessons')}>Try again</Btn>} />
          ) : !lessons.data ? (
            [0, 1].map((row) => (
              <div key={row} className="list-row">
                <Skeleton lines={3} width="60%" />
              </div>
            ))
          ) : list.length === 0 ? (
            <Blank title="No lessons yet" detail="Name an opening and the coach builds one." />
          ) : (
            list.map((lesson) => <LessonRow key={lesson.id} lesson={lesson} />)
          )}
        </div>
        <LearnOne />
      </div>
    </div>
  );
}

function LessonRow({ lesson }: { readonly lesson: LessonSummary }) {
  const progress = lesson.drilled_lines === 0 ? plural(lesson.line_count, 'line') : `${lesson.drilled_lines} of ${lesson.line_count} lines drilled`;
  return (
    <div className="list-row set-row">
      <div className="grow">
        <h3 className="clip">{lesson.title}</h3>
        <p className="muted clip">
          <i className={`stone stone-small${lesson.side === 'black' ? ' stone-black' : ''}`} />
          {lesson.opening.name} · {lesson.opening.eco}
        </p>
        <div className="set-status">
          <Meter value={lesson.drilled_lines} of={lesson.line_count} label={progress} />
          <small>
            {progress} · {whenText(lesson.created_at)}
          </small>
        </div>
      </div>
      <Btn iconEnd="next" onClick={() => navigate({ view: 'lesson', lesson: lesson.id })} aria-label={`Open: ${lesson.title}`}>
        {lesson.drilled_lines === 0 ? 'Start' : 'Continue'}
      </Btn>
    </div>
  );
}

function LearnOne() {
  const chat = useChat();
  const [name, setName] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const [side, setSide] = useState<'White' | 'Black'>('White');
  const ask = (opening: string) => {
    if (chat.draft.trim()) {
      showToast('Send or clear your draft in Coach first.', 'error');
      return;
    }
    chat.setDraft(`Teach me the ${opening.trim().replace(/^the /i, '')} as ${side}.`);
    navigate({ view: 'coach' });
    focusComposer();
  };
  return (
    <form
      className="box make-set"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) ask(name);
        else field.current?.focus();
      }}
    >
      <div className="box-head">
        <h2>Learn an opening</h2>
      </div>
      <div className="pad stack">
        <div className="field">
          <label htmlFor="opening">Opening</label>
          <input ref={field} id="opening" className="text" type="text" value={name} maxLength={80} placeholder="Type an opening or choose one" autoComplete="off" onChange={(event) => setName(event.target.value)} />
          <div className="chips chips-two">
            {IDEAS.map((idea) => (
              <button key={idea} type="button" className={`chip${name === idea ? ' chip-on' : ''}`} aria-pressed={name === idea} onClick={() => setName(idea)}>
                {idea}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="field-label">You play</span>
          <Choice label="You play" value={side} options={SIDES} onChange={setSide} />
        </div>
        <Btn look="primary" icon="coach" type="submit">
          Write the request
        </Btn>
        <small>You can check the message in Coach before you send it. Building a lesson takes a minute or two.</small>
      </div>
    </form>
  );
}
