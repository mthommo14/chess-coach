// The steps of the player's path: a list of them, and one with everything it is made of.
import { useState } from 'react';

import { api } from '@/api/client';
import type { Path, PathStep } from '@/api/types';

import { visit } from '../../drive/actions';
import { useEncyclopedia, usePath } from '../../drive/data';
import { begin, lessonName } from '../../drive/path';
import { provide, reload } from '../../resource';
import { showToast } from '../../toast';
import { messageOf } from '../../drive/walks';
import { Btn, Failed, Skeleton } from '../../ui';
import { Back } from '../Back';
import { Page, Rows, Section } from '../Page';
import { useSetMaker } from '../practise';
import { noteSight, pictureSight, useSight, type Sight } from '../sight';
import { beginWords, nextOf, stepNow, stepWord, todoKind } from './shelf';

export const placeOf = (id: string) => `step:${id}`;

/** The step's own position, or the first board of the first note that goes with it. */
export function sightOfStep({ id, title, board, notes }: PathStep): Sight | null {
  if (board) return pictureSight(placeOf(id), title, board);
  return notes[0] ? noteSight(notes[0].id, placeOf(id)) : null;
}

export function StepRows({ path, steps, shown, onPoint }: { readonly path: Path; readonly steps: readonly PathStep[]; readonly shown: string | null; readonly onPoint: (sight: Sight) => void }) {
  return (
    <Rows
      label={path.title}
      rows={steps.map((step) => ({ id: placeOf(step.id), title: step.title, detail: step.can, end: stepWord(step, path.now), current: placeOf(step.id) === shown, onClick: () => visit('lessons', placeOf(step.id)) }))}
      onPoint={(id) => {
        const step = steps.find((one) => placeOf(one.id) === id);
        const sight = step && sightOfStep(step);
        if (sight) onPoint(sight);
      }}
    />
  );
}

export function OneStep({ id }: { readonly id: string }) {
  const { data, error } = usePath();
  const step = data?.steps.find((one) => one.id === id);
  if (step) return <Step path={data!} step={step} />;
  return (
    <>
      <Back view="lessons">Lessons</Back>
      <Page lead="A step of your path">
        {data ? <p>This step is no longer on your path.</p> : error ? <Failed onRetry={() => reload('path')}>{error}</Failed> : <Skeleton label="Loading the step" lines={4} />}
      </Page>
    </>
  );
}

function Step({ path, step }: { readonly path: Path; readonly step: PathStep }) {
  const { making, error, make } = useSetMaker();
  const [changing, setChanging] = useState(false);
  const { shown, point } = useSight('lessons', sightOfStep(step));
  const topics = useEncyclopedia().data?.topics ?? [];
  const aboutNote = (id: string) => topics.flatMap((topic) => topic.notes).find((note) => note.id === id)?.about;
  const first = nextOf(step) ?? step.do[0] ?? null;
  const start = (todo: PathStep['do'][number]) => begin(todo, (request) => void make(todo.label, request));
  const skip = async () => {
    setChanging(true);
    try {
      provide('path', await api.skipStep(step.id, !step.skipped));
    } catch (caught) {
      showToast(messageOf(caught), { tone: 'error' });
    } finally {
      setChanging(false);
    }
  };
  const word = { known: 'You know this.', going: null, shaky: 'You knew this once. Go over it again.', open: null }[step.state];
  return (
    <>
      <Back view="lessons">Lessons</Back>
      <Page
        lead={step.title}
        about={step.can}
        acts={
          <>
            {first ? (
              <Btn look="ink" busy={making !== null} onClick={() => start(first)}>
                {beginWords(first)}
              </Btn>
            ) : null}
            {path.kind === 'desk' ? null : (
              <Btn busy={changing} onClick={() => void skip()}>
                {step.skipped ? 'Take it up again' : 'Skip this'}
              </Btn>
            )}
          </>
        }
      >
        {error ? <p className="problem" role="alert">{error}</p> : null}
        <Section title="Why this">
          <p>{[step.why, word, step.progress].filter(Boolean).join(' ')}</p>
          {step.next === null && path.kind === 'path' ? <p className="about">That is enough of it for today. It counts once you can still do it on another day.</p> : null}
        </Section>
        <Section title="What there is to do" detail={step.skipped ? 'Skipped' : `About ${step.minutes} minutes`}>
          <Rows
            label="What there is to do"
            rows={step.do.map((todo, index) => ({ id: String(index), title: lessonName(todo.label), detail: todoKind(todo), end: todo.done ? 'Done' : index === step.next && stepNow(path) === step ? 'Next' : undefined, onClick: () => start(todo) }))}
          />
        </Section>
        {step.notes.length > 0 ? (
          <Section title="Read about it">
            <Rows
              label="Read about it"
              rows={step.notes.map((note) => ({ id: note.id, title: note.title, detail: aboutNote(note.id), current: note.id === shown, onClick: () => visit('encyclopedia', note.id) }))}
              onPoint={(note) => void point(noteSight(note))}
            />
          </Section>
        ) : null}
      </Page>
    </>
  );
}
