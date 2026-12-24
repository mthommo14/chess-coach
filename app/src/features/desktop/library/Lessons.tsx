// The page of lessons. The player's path is there at one look, every step of it a board, with where one stands and what
// comes next. After it come the openings, endings and ideas that were begun or can be. A step, a lesson with its lines and
// the choice of something new are places of their own in the page.
import { useRef, type ReactNode } from 'react';

import type { Encyclopedia, GameSummary, LessonSummary, LevelName, Path, ProgressReport, WalkSummary } from '@/api/types';

import { openWalk, teach, visit } from '../drive/actions';
import { useEncyclopedia, useLessons, usePath, usePlayer, useProgress, useWalks } from '../drive/data';
import { begin } from '../drive/path';
import { useNewestGames } from '../games';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { Btn, Failed, Figurine, useStops } from '../ui';
import { useArrival } from './arrive';
import { rankOf } from './encyclopedia/shelf';
import { AnyLesson } from './lessons/AnyLesson';
import { OneLesson } from './lessons/OneLesson';
import { OneStep, placeOf, stepThing } from './lessons/Steps';
import { beginsWithPieces, firstLessons, howFar, inPairs, leadOf, leftHalfWay, lessonWords, offersFrom, stepsAfter, walksOn, walkWords, whereStopped, type FirstLesson, type Shelf } from './lessons/shelf';
import { Boards, Coming, Entries, Page, Section } from './Page';
import { useSetMaker } from './practise';
import { lessonSight, useThreadColors, walkSight } from './sight';
import { noteThing, useThings, type Thing } from './things';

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

function Shelves() {
  const walks = useWalks();
  const lessons = useLessons();
  const book = useEncyclopedia();
  const path = usePath();
  const progress = useProgress();
  const player = usePlayer();
  const newest = useNewestGames();
  // What stands where depends on all of them, so nothing is drawn that would move when the last one comes.
  if (![walks, lessons, book, path, progress, player, newest].every((one) => one.data || one.error)) {
    return (
      <Page name="Lessons">
        <Coming what="boards" count={13} label="Loading your lessons" />
      </Page>
    );
  }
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
  const colorOf = useThreadColors();
  const { making, error, make } = useSetMaker();
  const notes = topics.flatMap((topic) => topic.notes);
  const notesOf = (topic: string) => topics.find((one) => one.id === topic)?.notes ?? [];

  // ---------- the path ----------
  const first = firstLessons(notesOf('first-steps'), path, walks);
  const [pieces, whole] = [first.filter((one) => one.piece !== null), first.filter((one) => one.piece === null)];
  const row = beginsWithPieces(path) ? pieces : [];
  const early = level === 'new' || (level === 'beginner' && games.length === 0);
  const stepOf = (step: Path['steps'][number]) => stepThing(step, path!.now, notes, (todo) => begin(todo, (request) => void make(todo.label, request)), making !== null);
  const every = (path?.steps ?? []).map(stepOf);
  const after = path ? stepsAfter(path, row).map((step) => every.find(({ id }) => id === placeOf(step.id))!) : [];
  const firsts = first.map((one) => ({
    ...noteThing(one.note, 'teach', one.about),
    title: one.name,
    end: one.done ? 'Done' : one.next ? 'Next' : undefined,
    act: { label: one.done ? 'Look at it again' : 'Start the lesson', run: () => openFirst(one, walks) },
  }));

  // ---------- openings, endings and ideas ----------
  const walkThing = (walk: WalkSummary) => ({
    id: walk.id,
    sight: walkSight(walk),
    fen: walk.board?.fen,
    flip: walk.board?.orientation === 'black',
    color: colorOf('walk', walk.id),
    title: walk.title,
    ...walkWords(walk),
    ahead: `walk:${walk.id}`,
    under: { title: walk.title, about: walk.status === 'done' ? 'You went through it to its end.' : whereStopped(walk) },
    act: { label: walk.status === 'done' ? 'Look at it again' : 'Carry on', run: () => openWalk(walk.id, walk.title) },
    note: walk.note,
  });
  const lessonThing = (lesson: LessonSummary) => ({
    id: lesson.id,
    sight: lessonSight(lesson),
    fen: lesson.board?.fen,
    flip: lesson.board?.orientation === 'black',
    color: colorOf('lesson', lesson.id),
    title: lesson.title.replace(/ for (White|Black)$/, ''),
    ...lessonWords(lesson, due),
    ahead: `lesson:${lesson.id}`,
    under: { title: lesson.title, about: `${lessonWords(lesson, due).detail}.` },
    act: { label: 'See its lines', run: () => visit('lessons', lesson.id) },
  });
  const shelves = (['openings', 'endgames', 'ideas'] as const).map((name) => ({
    name,
    things: [
      ...inPairs(walksOn(name, walks), name === 'openings' ? lessons : []).map((one) => ('line_count' in one ? lessonThing(one) : walkThing(one))),
      ...(name === 'ideas' ? [] : offersFrom(notesOf(name), { rank: rankOf(level), walks, path, lessons, games })).map(({ note, detail }) => noteThing(note, 'teach', detail)),
    ],
  }));

  // ---------- what comes next ----------
  const lead = leadOf({ walks, path, due });
  const things: readonly Thing[] = [...every, ...firsts, ...shelves.flatMap((shelf) => shelf.things)];
  const wanted = lead.kind === 'walk' ? lead.walk.id : lead.kind === 'step' ? placeOf(lead.step.id) : lead.kind === 'due' ? lead.due.lesson_id : null;
  const next = things.find(({ id }) => id === wanted) ?? (lead.kind === 'walk' ? walkThing(lead.walk) : undefined);
  const { shown, choices, see, begin: starts, under } = useThings('lessons', next && !things.includes(next) ? [...things, next] : things, next);

  const beginning =
    first.length > 0 && row.length === 0 ? (
      <Section title="From the very beginning">
        <Pieces lessons={pieces} walks={walks} shown={shown} onPoint={see} />
        <Entries label="The game" entries={choices(firsts.filter(({ id }) => whole.some((one) => one.note.id === id)))} onPoint={see} />
      </Section>
    ) : null;
  return (
    <Page
      name="Lessons"
      lead={lead.title}
      about={lead.about}
      begin={starts}
      acts={next ? null : <Btn look="ink" onClick={() => visit('lessons', ANY)}>Teach me something</Btn>}
      tools={next ? <Btn look="quiet" icon="plus" onClick={() => visit('lessons', ANY)}>Learn something else</Btn> : null}
    >
      {under}
      {error ? <p className="problem" role="alert">{error}</p> : null}
      {problem}
      {early ? beginning : null}
      {path ? (
        <Section title={path.title} detail={howFar(path)}>
          {row.length > 0 ? <Pieces lessons={row} walks={walks} shown={shown} onPoint={see} /> : null}
          <Boards label={path.title} boards={choices(after)} inOrder={path.kind === 'path'} onPoint={see} />
        </Section>
      ) : null}
      {shelves.map(({ name, things: some }) =>
        some.length > 0 ? (
          <Section key={name} title={TITLES[name]}>
            <Entries label={TITLES[name]} entries={choices(some)} onPoint={see} />
          </Section>
        ) : null,
      )}
      {early ? null : beginning}
    </Page>
  );
}

/** On with one of the first lessons. One that is done leads to its step, where its boards and its game are. */
function openFirst({ note, step, done }: FirstLesson, walks: readonly WalkSummary[]) {
  const going = leftHalfWay(walks.filter((walk) => walk.note === note.id));
  if (going) openWalk(going.id, going.title);
  else if (done && step) visit('lessons', placeOf(step));
  else teach({ note: note.id }, note.title, 'together');
}

/** The six pieces in a row. All of them can be opened. */
function Pieces({ lessons, walks, shown, onPoint }: { readonly lessons: readonly FirstLesson[]; readonly walks: readonly WalkSummary[]; readonly shown: string | null; readonly onPoint: (id: string) => void }) {
  const { list, stop } = useStops(lessons.length, lessons.findIndex((one) => one.next));
  // The page begins with the step of the path that the next of them belongs to.
  const isOn = ({ note, next, step }: FirstLesson) => note.id === shown || (next && step !== null && placeOf(step) === shown);
  return (
    <div className="pieces-path" role="group" aria-label="The six pieces" {...list}>
      {lessons.map((one, index) => (
        <button
          key={one.note.id}
          type="button"
          className={[one.done && 'done', one.next && 'next', isOn(one) && 'on'].filter(Boolean).join(' ')}
          aria-label={[one.note.title, one.done && 'done', one.next && 'next'].filter(Boolean).join(', ')}
          onClick={() => openFirst(one, walks)}
          onPointerMove={(event) => event.pointerType !== 'touch' && one.note.id !== shown && onPoint(one.note.id)}
          onFocus={() => onPoint(one.note.id)}
          {...stop(index)}
        >
          <Figurine piece={one.piece!} />
          <span>{one.name}</span>
        </button>
      ))}
    </div>
  );
}
