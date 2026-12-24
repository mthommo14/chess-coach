// What the coach keeps in mind about the player between conversations: the plan they made, and its notes. Each one opens
// in full, and can be deleted for good.
import { useState, type MouseEvent } from 'react';

import { api } from '@/api/client';
import type { KeptNote, TrainingPlan } from '@/api/types';

import { useKept } from '../../drive/data';
import { messageOf } from '../../drive/walks';
import { invalidate } from '../../resource';
import { closeOver, Over } from '../../shell/Over';
import { Btn } from '../../ui';
import { Rows, Section } from '../Page';
import { dayWords, NOTE_WORDS, planWords } from './words';

export function InMind() {
  const { data } = useKept();
  const [open, setOpen] = useState<string | null>(null);
  if (!data || (!data.plan && data.notes.length === 0)) return null;
  const { plan, notes } = data;
  const note = notes.find(({ id }) => id === open);
  const rows = [
    ...(plan ? [{ id: plan.id, title: plan.title, detail: planWords(plan), end: 'Your plan', onClick: () => setOpen(plan.id) }] : []),
    ...notes.map(({ id, kind, text }) => ({ id, title: text, detail: NOTE_WORDS[kind], onClick: () => setOpen(id) })),
  ];
  return (
    <Section title="What I keep in mind">
      <Rows label="What I keep in mind" rows={rows} />
      {plan && open === plan.id ? <Whole key={open} of={plan} onClose={() => setOpen(null)} /> : null}
      {note ? <Whole key={open} of={note} onClose={() => setOpen(null)} /> : null}
    </Section>
  );
}

/** One of them in full. */
function Whole({ of: one, onClose }: { readonly of: TrainingPlan | KeptNote; readonly onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const title = 'days' in one ? one.title : NOTE_WORDS[one.kind];
  const remove = ({ currentTarget }: MouseEvent) => {
    setBusy(true);
    setProblem(null);
    api.deleteKept(one.id).then(
      () => {
        closeOver({ currentTarget });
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
      {'days' in one ? (
        <ol className="days" tabIndex={0} aria-label={title}>
          {one.days.map(({ on, what }) => (
            <li key={on} aria-current={on === one.today ? 'date' : undefined}>
              <b>{on === one.today ? 'Today' : dayWords(on)}</b> {what}
            </li>
          ))}
        </ol>
      ) : <p>{one.text}</p>}
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div className="acts">
        <Btn look="ink" onClick={closeOver}>Keep it</Btn>
        <Btn busy={busy} onClick={remove}>Delete</Btn>
      </div>
    </Over>
  );
}
