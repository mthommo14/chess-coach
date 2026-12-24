// One opening lesson: what it is about, how the player's games went, and its lines, each to be played from memory.
import type { Lesson } from '@/api/types';

import { drillLesson, openLesson, openSet, visit } from '../../drive/actions';
import { useLessonOf, useProgress } from '../../drive/data';
import { firstSentences, plural } from '../../format';
import { branchName, startHere } from '../../lessonModel';
import { reload } from '../../resource';
import { fenAt, lineFrom, moveName } from '../../store/line';
import { colorName, START_FEN } from '../../store/model';
import { Btn, Failed, Skeleton } from '../../ui';
import { Back } from '../Back';
import { Entries, Page, Rows, Section } from '../Page';
import { lineSight } from '../sight';
import { useThings } from '../things';
import { lineToDrill, lineWord } from './shelf';

export function OneLesson({ id }: { readonly id: string }) {
  const { data, error, missing } = useLessonOf(id);
  if (data) return <Open lesson={data} />;
  return (
    <>
      <Back view="lessons">Lessons</Back>
      <Page lead="A lesson">
        {missing ? <p>This lesson is no longer here.</p> : error ? <Failed onRetry={() => reload(`lesson:${id}`)}>{error}</Failed> : <Skeleton label="Loading the lesson" lines={5} />}
      </Page>
    </>
  );
}

/** "You had it in 9 games: 4 won, 1 drawn, 4 lost." and where the player leaves it. */
function recordOf(lesson: Lesson): string | null {
  const record = lesson.your_record;
  if (!record || record.games === 0) return null;
  const { games, wins, draws, losses } = record;
  const leave = startHere(lesson);
  return [
    `You had it in ${plural(games, 'game')}: ${wins} won, ${draws} drawn, ${losses} lost.`,
    leave && `In ${leave.leave.games} of them you played ${moveName(leave.leave.fen, leave.leave.move.san)}. The lesson plays ${moveName(leave.leave.fen, leave.move.san)} there.`,
  ].filter(Boolean).join(' ');
}

function Open({ lesson }: { readonly lesson: Lesson }) {
  const due = useProgress().data?.lessons.due.filter((line) => line.lesson_id === lesson.id) ?? [];
  const next = lineToDrill(lesson.lines, due);
  const first = next ?? lesson.lines[0] ?? null;
  const lines = lesson.lines.map((line) => {
    const played = lineFrom(START_FEN, line.moves, 'lesson');
    return {
      id: line.id,
      sight: lineSight(lesson, line),
      // Where it leads, since they all begin alike.
      fen: fenAt({ ...played, cursor: played.moves.length }),
      flip: lesson.side === 'black',
      title: line.name,
      detail: branchName(lesson, line),
      end: lineWord(line, due),
      under: { title: line.name, about: `You have ${colorName(lesson.side)}. ${line.drills === 0 ? 'You have not played it from memory yet.' : 'Play it from memory once more.'}` },
      act: { label: line !== first ? 'Play this line' : next === null ? 'Play a line once more' : due.length > 0 ? 'Play the line that is due' : 'Play the next line', run: () => drillLesson(lesson, line) },
      also: line === first ? <Btn onClick={() => openLesson(lesson)}>Read it through</Btn> : null,
    };
  });
  const { choices, see, begin, under } = useThings('lessons', lines, lines.find(({ id }) => id === first?.id));
  const record = recordOf(lesson);
  return (
    <>
      <Back view="lessons">Lessons</Back>
      <Page lead={lesson.title} about={firstSentences(lesson.intro, 3)} begin={begin}>
        {under}
        <Section title="Its lines" detail="Play one from memory" about="A line you know comes back after some days, to see whether it stayed.">
          <Entries label="Its lines" entries={choices(lines)} onPoint={see} />
        </Section>
        {record ? (
          <Section title="Your games">
            <p>{record}</p>
          </Section>
        ) : null}
        <Section title="Goes with it">
          <Rows
            label="Goes with it"
            rows={[
              ...(lesson.puzzle_set_id ? [{ id: 'puzzles', title: 'Its puzzles', detail: 'From games with this opening', onClick: () => openSet({ id: lesson.puzzle_set_id!, title: lesson.opening.name }) }] : []),
              { id: 'look-up', title: 'Look it up', detail: 'What the encyclopedia says about it', onClick: () => visit('encyclopedia', `?${lesson.opening.name.split(': ').at(-1)!}`) },
            ]}
          />
          {lesson.links.length > 0 ? (
            <ul className="links">
              {lesson.links.map((link) => (
                <li key={link.url}>
                  <a href={link.url} target="_blank" rel="noreferrer">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </Section>
      </Page>
    </>
  );
}
