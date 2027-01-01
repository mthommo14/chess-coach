// What the coach keeps in mind about the player between conversations: the plan they made, and its notes. All of it can be
// read in full here, is changed by telling the coach, and is deleted for good when the player wants that.
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';

import { api } from '@/api/client';
import type { Kept, KeptNote, NoteKind, TrainingPlan } from '@/api/types';

import { focusComposer } from '../../coach/TextBox';
import { useKept } from '../../drive/data';
import { messageOf } from '../../drive/walks';
import { dayText } from '../../format';
import { invalidate, reload } from '../../resource';
import { closeOver, Over } from '../../shell/Over';
import { Blank, Btn, Failed, IconBtn, Skeleton } from '../../ui';
import { Page, Section } from '../Page';
import { dayWords, NOTE_WORDS, planWords } from './words';

/** What matters longest comes first. */
const KINDS: readonly NoteKind[] = ['goal', 'preference', 'check', 'session'];

export const keptCount = (kept: Kept | null): number => (kept ? kept.notes.length + (kept.plan ? 1 : 0) : 0);

/** The buttons that delete, in the order they stand. */
const forgets = () => [...document.querySelectorAll<HTMLElement>('.page :is(.kept .ib, .forget)')];

export function InMind() {
  const { data, error } = useKept();
  const [open, setOpen] = useState<string | null>(null);
  const empty = data !== null && keptCount(data) === 0;
  const forget = data && [data.plan, ...data.notes].find((one) => one?.id === open);
  /** The place of the one that was just deleted. The focus is on its button until the list comes without it, and goes on at the next one. */
  const gone = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (gone.current === null || document.activeElement !== document.body) return;
    const left = forgets();
    (left[Math.min(gone.current, left.length - 1)] ?? document.querySelector<HTMLElement>('.page .blank .btn'))?.focus();
    gone.current = null;
  }, [data]);
  return (
    <>
      <Page
        lead="What I keep in mind"
        about={empty ? undefined : 'I think of this in every conversation. To change something, tell me in the box below.'}
      >
        {!data ? (
          error ? <Failed onRetry={() => reload('kept')}>{error}</Failed> : <Skeleton label="Loading what I keep in mind" lines={5} />
        ) : empty ? (
          <Blank
            title="Nothing yet."
            detail="Tell me what you are working towards, or how you like things explained. I write it down here, and you can delete it at any time."
            action={<Btn look="ink" onClick={focusComposer}>Tell me something</Btn>}
          />
        ) : (
          <>
            {data.plan ? <Plan plan={data.plan} onForget={() => setOpen(data.plan!.id)} /> : null}
            {KINDS.map((kind) => {
              const notes = data.notes.filter((note) => note.kind === kind);
              return notes.length === 0 ? null : (
                <Section key={kind} title={NOTE_WORDS[kind]}>
                  <ul className="kept">
                    {notes.map((note) => (
                      <li key={note.id}>
                        <p id={`kept-${note.id}`}>{note.text} <small>{dayText(note.created_at)}</small></p>
                        <IconBtn icon="x" label="Forget it" about={`kept-${note.id}`} onClick={() => setOpen(note.id)} />
                      </li>
                    ))}
                  </ul>
                </Section>
              );
            })}
          </>
        )}
      </Page>
      {forget ? <Forget key={forget.id} of={forget} onClose={() => setOpen(null)} onGone={() => (gone.current = forgets().indexOf(document.activeElement as HTMLElement))} /> : null}
    </>
  );
}

function Plan({ plan, onForget }: { readonly plan: TrainingPlan; readonly onForget: () => void }) {
  const { title, days, today } = plan;
  const now = days.some(({ on }) => on === today);
  return (
    <Section title={title} detail="Your plan" filter={<IconBtn icon="x" className="forget" label="Forget the plan" onClick={onForget} />}>
      {now ? null : <p className="says">{planWords(plan)}.</p>}
      <ol className="days">
        {days.map(({ on, what }) => (
          <li key={on} className={on < today ? 'past' : undefined} aria-current={on === today ? 'date' : undefined}>
            <b>{on === today ? 'Today' : dayWords(on)}</b>
            <span>{what}</span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

/** The question before one of them is deleted, because that cannot be undone. */
function Forget({ of: one, onClose, onGone }: { readonly of: TrainingPlan | KeptNote; readonly onClose: () => void; /** It is deleted, and the focus is where it was before the question. */ readonly onGone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isPlan = 'days' in one;
  const title = isPlan ? 'Forget this plan?' : 'Forget this?';
  const remove = ({ currentTarget }: MouseEvent) => {
    setBusy(true);
    setProblem(null);
    api.deleteKept(one.id).then(
      () => {
        closeOver({ currentTarget });
        onGone();
        for (const kind of ['kept', 'player']) invalidate(kind);
      },
      (error: unknown) => {
        setBusy(false);
        setProblem(messageOf(error));
      },
    );
  };
  return (
    <Over label={title} className="remove" onClose={onClose}>
      <h2>{title}</h2>
      <p>{isPlan ? one.title : one.text}</p>
      <p>It is deleted for good.</p>
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div className="acts">
        {/* The first of them has the focus, and is the one that does no harm. */}
        <Btn look="ink" onClick={closeOver}>Keep it</Btn>
        <Btn busy={busy} onClick={remove}>Forget it</Btn>
      </div>
    </Over>
  );
}
