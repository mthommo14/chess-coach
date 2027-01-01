// The steps of the player's path: a list of them, and one with everything it is made of.
import { useState } from 'react';

import { api } from '@/api/client';
import type { NoteSummary, Path, PathStep } from '@/api/types';

import { visit } from '../../drive/actions';
import { useEncyclopedia, usePath } from '../../drive/data';
import { begin, lessonName } from '../../drive/path';
import type { IconName } from '../../Icon';
import { provide, reload } from '../../resource';
import { showToast } from '../../toast';
import { messageOf } from '../../drive/walks';
import { Btn, Failed, Skeleton } from '../../ui';
import { Back } from '../Back';
import { Entries, Page, Section } from '../Page';
import { useSetMaker } from '../practise';
import { noteSight, pictureSight, type Sight } from '../sight';
import { noteThing, useThings } from '../things';
import { beginWords, nextOf, stepNow, stepWords, todoKind } from './shelf';

export const placeOf = (id: string) => `step:${id}`;

/** The step's own position, or the first board of the first note that goes with it. */
function sightOfStep({ id, title, board, notes }: PathStep): Sight | null {
  if (board) return pictureSight(placeOf(id), title, board);
  return notes[0] ? noteSight(notes[0].id, placeOf(id)) : null;
}

const SIGNS = { walk: 'graduation-cap', puzzles: 'puzzle', play: 'swords', ask: 'message-square' } as const satisfies Record<PathStep['do'][number]['kind'], IconName>;

/** A step as a board of the path: a press opens its place, and what comes next in it can be begun from under the board. */
export function stepThing(step: PathStep, now: string | null, notes: readonly NoteSummary[], start: (todo: PathStep['do'][number]) => void, busy: boolean) {
  const todo = nextOf(step) ?? step.do[0];
  const place = placeOf(step.id);
  const picture = step.board ?? notes.find(({ id }) => id === step.notes[0]?.id)?.board;
  const game = step.id === now && todo?.kind === 'play' ? todo : null;
  const open = () => visit('lessons', place);
  return {
    id: place,
    // A game that comes next is shown before its first move.
    sight: game ? pictureSight(place, game.label, { fen: game.start.fen, orientation: game.start.color, last_move: null }) : sightOfStep(step),
    fen: picture?.fen,
    flip: picture?.orientation === 'black',
    icon: todo && SIGNS[todo.kind],
    title: step.title,
    detail: stepWords(step, now),
    came: step.state === 'known' ? ('right' as const) : undefined,
    under: { title: step.title, about: `${step.can} ${step.state === 'known' ? 'You know this.' : `About ${step.minutes} minutes.`}` },
    act: todo ? { label: beginWords(todo), run: () => start(todo), busy } : { label: 'Look at it', run: open },
    open,
  };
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
  const notes = useEncyclopedia().data?.topics.flatMap((topic) => topic.notes) ?? [];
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
  const first = nextOf(step) ?? step.do[0];
  const thing = stepThing(step, path.now, notes, start, making !== null);
  // It is about the whole step, so it is there whatever part of it is on the board.
  const skips = path.kind === 'desk' ? null : (
    <Btn busy={changing} onClick={() => void skip()}>
      {step.skipped ? 'Take it up again' : 'Skip this'}
    </Btn>
  );
  const whole = {
    ...thing,
    // The page has the name of the step over it already, so under the board stands what its button begins.
    under: first ? { title: lessonName(first.label), about: `${todoKind(first)}.` } : thing.under,
    open: undefined,
    also: skips,
  };
  const parts = step.do.map((todo, index) => {
    const id = `part:${index}`;
    const title = lessonName(todo.label);
    const about = todo.kind === 'walk' ? notes.find((note) => note.id === todo.start.note)?.board : todo.kind === 'play' ? { fen: todo.start.fen, orientation: todo.start.color, last_move: null } : null;
    const act = { label: beginWords(todo), run: () => start(todo), busy: making === todo.label };
    return { id, sight: about ? pictureSight(id, title, about) : null, fen: about?.fen, flip: about?.orientation === 'black', icon: SIGNS[todo.kind], title, detail: todoKind(todo), end: todo.done ? 'Done' : index === step.next && step.do.length > 1 && stepNow(path) === step ? 'Next' : undefined, under: { title, about: `${todoKind(todo)}.` }, act, also: skips };
  });
  const reads = step.notes.map(({ id, title }) => {
    const note = notes.find((one) => one.id === id);
    return note ? noteThing(note, 'read') : { id, sight: noteSight(id), title, under: { title, about: null }, act: { label: 'Read it', run: () => visit('encyclopedia', id) } };
  });
  const { choices, see, begin: starts, under } = useThings('lessons', [whole, ...parts, ...reads], whole);
  return (
    <>
      <Back view="lessons">Lessons</Back>
      <Page lead={step.title} about={step.can} begin={starts}>
        {under}
        {error ? <p className="problem" role="alert">{error}</p> : null}
        <Section title="Why this">
          <p>{[step.why, word, step.progress].filter(Boolean).join(' ')}</p>
          {step.next === null && path.kind === 'path' ? <p className="about">That is enough of it for today. It counts once you can still do it on another day.</p> : null}
        </Section>
        <Section title="What there is to do" detail={step.skipped ? 'Skipped' : `About ${step.minutes} minutes`}>
          <Entries label="What there is to do" entries={choices(parts)} onPoint={see} />
        </Section>
        {reads.length > 0 ? (
          <Section title="Read about it">
            <Entries label="Read about it" entries={choices(reads)} onPoint={see} />
          </Section>
        ) : null}
      </Page>
    </>
  );
}
