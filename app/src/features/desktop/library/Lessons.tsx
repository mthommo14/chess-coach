// The page of lessons. It begins with the one thing to do next, and has everything that was begun or can be. A step of
// the path, a lesson with its lines and the choice of something new are places of their own in it. The board beside it
// shows what is pointed at.
import '../styles/lessons.css';

import { useRef, useState, type ReactNode } from 'react';

import type { Encyclopedia, GameSummary, LessonSummary, LevelName, Path, ProgressReport, WalkSummary } from '@/api/types';

import { openWalk, teach, visit } from '../drive/actions';
import { useEncyclopedia, useLessons, usePath, usePlayer, useProgress, useWalks } from '../drive/data';
import { begin } from '../drive/path';
import { useNewestGames } from '../games';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { Btn, Failed, Figurine, Skeleton, useStops } from '../ui';
import { useArrival } from './arrive';
import { rankOf } from './encyclopedia/shelf';
import { AnyLesson } from './lessons/AnyLesson';
import { OneLesson } from './lessons/OneLesson';
import { OneStep, sightOfStep, StepRows } from './lessons/Steps';
import { beginWords, firstLessons, howFar, leadOf, leftHalfWay, lessonWords, offersFrom, stepsShown, walksOn, walkWords, type FirstLesson, type Lead, type Shelf } from './lessons/shelf';
import { Page, Rows, Section } from './Page';
import { useSetMaker } from './practise';
import { lessonSight, noteSight, useSight, useThreadColors, walkSight, type Sight } from './sight';

/** Where somebody chooses what to learn. */
const ANY = 'any';
const STEP = 'step:';

export function Lessons() {
  const { at } = useWorkspace();
  const place = useRef<HTMLDivElement>(null);
  const arrival = useArrival(at, place);
  return (
    <div ref={place} className="lessons" {...arrival}>
      {at === null ? <Shelves /> : at === ANY ? <AnyLesson /> : at.startsWith(STEP) ? <OneStep key={at} id={at.slice(STEP.length)} /> : <OneLesson key={at} id={at} />}
    </div>
  );
}

const TITLES = { openings: 'Openings', endgames: 'Endings', ideas: 'Ideas' } as const satisfies Record<Shelf, string>;

/** Shown while the way on is not known yet. The title keeps its place. */
const Waiting = () => (
  <Page lead="Lessons">
    <Skeleton label="Loading your lessons" rows={6} />
  </Page>
);

function Shelves() {
  const walks = useWalks();
  const lessons = useLessons();
  const book = useEncyclopedia();
  const path = usePath();
  // What stands where depends on all of them, so nothing is drawn that would move when the last one comes.
  const progress = useProgress();
  const player = usePlayer();
  const newest = useNewestGames();
  if (![walks, lessons, book, path, progress, player, newest].every((one) => one.data || one.error)) return <Waiting />;
  const wrong = [walks, lessons, book, path].find((one) => !one.data);
  return (
    <Ready
      walks={walks.data ?? []}
      lessons={lessons.data ?? []}
      topics={book.data?.topics ?? []}
      path={path.data}
      due={progress.data?.lessons.due ?? []}
      level={player.data?.level.name ?? null}
      games={newest.data?.games ?? []}
      problem={wrong ? <Failed onRetry={() => ['walks', 'lessons', 'encyclopedia', 'path'].forEach(reload)}>{wrong.error}</Failed> : null}
    />
  );
}

const sightOfLead = (lead: Lead): Sight | null => (lead.kind === 'walk' ? walkSight(lead.walk) : lead.kind === 'step' ? sightOfStep(lead.step) : null);

function Ready({ walks, lessons, topics, path, due, level, games, problem }: {
  readonly walks: readonly WalkSummary[];
  readonly lessons: readonly LessonSummary[];
  readonly topics: Encyclopedia['topics'];
  readonly path: Path | null;
  readonly due: ProgressReport['lessons']['due'];
  readonly level: LevelName | null;
  readonly games: readonly GameSummary[];
  /** What could not be read. The rest is there all the same. */
  readonly problem: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const colorOf = useThreadColors();
  const { making, error, make } = useSetMaker();
  const lead = leadOf({ walks, path, due });
  const { shown, point } = useSight('lessons', sightOfLead(lead));
  const notesOf = (topic: string) => topics.find((one) => one.id === topic)?.notes ?? [];
  const first = firstLessons(notesOf('first-steps'), walks);
  const early = level === 'new' || level === 'beginner';

  const openLead = () => {
    if (lead.kind === 'walk') openWalk(lead.walk.id, lead.walk.title);
    else if (lead.kind === 'step') begin(lead.todo, (request) => void make(lead.todo.label, request));
    else if (lead.kind === 'due') visit('lessons', lead.due.lesson_id);
  };
  const beginning = first.length > 0 ? <Beginning key="first" lessons={first} walks={walks} shown={shown} onPoint={(id) => void point(noteSight(id))} /> : null;

  const shelf = (name: Shelf) => {
    const begun = walksOn(name, walks);
    const mine = name === 'openings' ? lessons : [];
    const offers = name === 'ideas' ? [] : offersFrom(notesOf(name), { rank: rankOf(level), walks, path, lessons, games });
    const sights = new Map<string, Sight>([...mine.map(lessonSight), ...begun.map(walkSight), ...offers.map((one) => noteSight(one.note.id))].map((sight) => [sight.id, sight]));
    const rows = [
      ...mine.map((lesson) => ({
        id: lesson.id,
        fen: lesson.board?.fen,
        flip: lesson.board?.orientation === 'black',
        color: colorOf('lesson', lesson.id),
        title: lesson.title.replace(/ for (White|Black)$/, ''),
        ...lessonWords(lesson, due),
        onClick: () => visit('lessons', lesson.id),
      })),
      ...begun.map((walk) => ({
        id: walk.id,
        fen: walk.board?.fen,
        flip: walk.board?.orientation === 'black',
        color: colorOf('walk', walk.id),
        title: walk.title,
        ...walkWords(walk),
        onClick: () => openWalk(walk.id, walk.title),
      })),
      ...offers.map(({ note, detail }) => ({ id: note.id, title: note.title, detail, onClick: () => teach({ note: note.id }, note.title) })),
    ];
    if (rows.length === 0) return null;
    return (
      <Section key={name} title={TITLES[name]}>
        <Rows label={TITLES[name]} rows={rows.map((row) => ({ ...row, current: row.id === shown }))} onPoint={(id) => void point(sights.get(id)!)} />
      </Section>
    );
  };

  return (
    <Page
      lead={lead.title}
      about={lead.about}
      acts={
        <>
          {lead.kind === 'none' ? null : (
            <Btn look="ink" busy={making !== null} onClick={openLead}>
              {lead.kind === 'walk' ? 'Carry on' : lead.kind === 'step' ? beginWords(lead.todo) : 'See the line'}
            </Btn>
          )}
          <Btn look={lead.kind === 'none' ? 'ink' : 'bare'} onClick={() => visit('lessons', ANY)}>
            {lead.kind === 'none' ? 'Teach me something' : 'Teach me something else'}
          </Btn>
        </>
      }
    >
      {error ? <p className="problem" role="alert">{error}</p> : null}
      {problem}
      {early ? beginning : null}
      {path ? (
        <Section title={path.title} detail={howFar(path)}>
          <StepRows path={path} steps={stepsShown(path, all)} shown={shown} onPoint={(sight) => void point(sight)} />
          {stepsShown(path, false).length < path.steps.length ? (
            <Btn look="quiet" className="all-steps" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Only the next few' : `All ${path.steps.length} steps`}
            </Btn>
          ) : null}
        </Section>
      ) : null}
      {shelf('openings')}
      {shelf('endgames')}
      {shelf('ideas')}
      {early ? null : beginning}
    </Page>
  );
}

/** The six pieces in a row, and the two lessons about the game under them. All of them can be opened. */
function Beginning({ lessons, walks, shown, onPoint }: { readonly lessons: readonly FirstLesson[]; readonly walks: readonly WalkSummary[]; readonly shown: string | null; readonly onPoint: (id: string) => void }) {
  const pieces = lessons.filter((one) => one.piece !== null);
  const others = lessons.filter((one) => one.piece === null);
  const { list, stop } = useStops(pieces.length, pieces.findIndex((one) => one.state === 'next'));
  const open = ({ note }: FirstLesson) => {
    const going = leftHalfWay(walks.filter((walk) => walk.note === note.id));
    if (going) openWalk(going.id, going.title);
    else teach({ note: note.id }, note.title, 'together');
  };
  return (
    <Section title="From the very beginning">
      <div className="pieces-path" role="group" aria-label="The six pieces" {...list}>
        {pieces.map((one, index) => (
          <button
            key={one.note.id}
            type="button"
            className={one.state}
            aria-label={`${one.note.title}${one.state === 'done' ? ', done' : one.state === 'next' ? ', next' : ''}`}
            onClick={() => open(one)}
            onPointerEnter={(event) => event.pointerType !== 'touch' && onPoint(one.note.id)}
            onFocus={() => onPoint(one.note.id)}
            {...stop(index)}
          >
            <Figurine piece={one.piece!} />
            <span>{one.name}</span>
          </button>
        ))}
      </div>
      <Rows
        label="The game"
        rows={others.map((one) => ({ id: one.note.id, title: one.name, detail: one.about, end: one.state === 'done' ? 'Done' : one.state === 'next' ? 'Next' : undefined, current: one.note.id === shown, onClick: () => open(one) }))}
        onPoint={onPoint}
      />
    </Section>
  );
}
