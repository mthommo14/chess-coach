import type { Lesson } from '@/api/types';

import { changeDrill, drillLine, openSet, plays, show } from '../drive/actions';
import { useLesson } from '../drive/data';
import { lessonShow } from '../drive/shows';
import { drillTurn, TRIES_BEFORE_HINT, type Drill } from '../drill';
import { plural } from '../format';
import { Icon } from '../Icon';
import { branchName } from '../lessonModel';
import { reload } from '../resource';
import { moveName, shownFen } from '../store/line';
import { colorName, type Tab } from '../store/model';
import { chooseBranch, drillHelp, drillOf, endDrill } from '../store/subjects';
import { workspace } from '../store/workspace';
import { playUci } from '@/features/puzzle/puzzleMachine';
import { Btn, Failed, Row, Skeleton } from '../ui';

export function LessonTool({ tab }: { readonly tab: Tab }) {
  const { data: lesson, error } = useLesson(tab);
  if (tab.subject.kind !== 'lesson') return null;
  const { id, branch } = tab.subject;
  if (!lesson) return error ? <Failed onRetry={() => reload(`lesson:${id}`)}>{error}</Failed> : <Skeleton label="Loading the lesson" lines={5} />;
  const drill = drillOf(tab);
  if (drill) return <Drilling tab={tab} lesson={lesson} drill={drill} />;
  const line = lesson.lines.find((one) => one.id === branch) ?? lesson.lines[0];
  // What the lesson says of the move on the board.
  const note = tab.line.moves[tab.line.cursor - 1]?.note ?? null;
  return (
    <>
      <div className="meta">Lesson · {colorName(lesson.side)}</div>
      <h1>{lesson.opening.name}</h1>
      {note ? <p>{note}</p> : null}
      {line ? (
        <div className="actions">
          <Btn look="primary" icon="play" onClick={() => show(lessonShow(tab, line, plays()))}>
            Show me
          </Btn>
          <Btn icon="rotate-ccw" onClick={() => drillLine(line)}>
            Drill
          </Btn>
          {lesson.puzzle_set_id ? (
            <Btn icon="puzzle" onClick={() => openSet(lesson.puzzle_set_id!)}>
              Puzzles
            </Btn>
          ) : null}
        </div>
      ) : null}
      <div className="lines">
        {lesson.lines.map((one, index) => (
          <Row
            key={one.id}
            icon={one.drills > 0 ? 'circle-check' : index === 0 ? 'book-open' : 'git-branch'}
            tone={one.drills > 0 ? 'good' : undefined}
            title={branchName(lesson, one)}
            label={`${branchName(lesson, one)}, ${one.name}${one.drills > 0 ? ', drilled' : ''}`}
            extra={index === 0 ? 'Main' : null}
            current={one === line}
            onClick={() => workspace.change((now) => chooseBranch(now, lesson, one))}
          />
        ))}
      </div>
      {lesson.links.length > 0 ? (
        <div className="links">
          {lesson.links.map((link) => (
            <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
              {link.label}
              <Icon name="external-link" />
            </a>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** The line from memory. After two wrong tries the board points at the move. */
function Drilling({ tab, lesson, drill }: { readonly tab: Tab; readonly lesson: Lesson; readonly drill: Drill }) {
  const turn = drillTurn(drill);
  const stop = () => workspace.change((now) => endDrill(now, lesson));
  if (turn === 'done') {
    const at = lesson.lines.findIndex((line) => line.id === drill.line.id);
    const next = lesson.lines[at + 1];
    return (
      <>
        <div className="meta">{branchName(lesson, drill.line)}</div>
        <h1>Line finished</h1>
        <p>{drill.mistakes === 0 ? 'No mistakes.' : `${plural(drill.mistakes, 'mistake')}.`}</p>
        <div className="actions">
          {next ? (
            <Btn look="primary" icon="chevron-right" onClick={() => drillLine(next)}>
              Next line
            </Btn>
          ) : null}
          <Btn look={next ? 'plain' : 'outline'} icon="rotate-ccw" onClick={() => drillLine(drill.line)}>
            Again
          </Btn>
          <Btn onClick={stop}>Done</Btn>
        </div>
      </>
    );
  }
  const shown = drill.tries >= TRIES_BEFORE_HINT;
  const expected = drill.line.moves[drill.at]!;
  const fen = shownFen(tab);
  const tried = drill.wrong && !shown ? playUci(fen, drill.wrong)?.san : null;
  return (
    <>
      <div className="meta">{branchName(lesson, drill.line)}</div>
      <h1>Play {colorName(lesson.side)} from memory</h1>
      <p>{shown && turn === 'you' ? `The lesson plays ${moveName(fen, expected.san)}.` : tried ? `Not ${tried}.` : null}</p>
      <div className="actions">
        {shown ? null : (
          <Btn look="outline" icon="lightbulb" disabled={turn !== 'you'} onClick={() => changeDrill(drillHelp, tab.id)}>
            Show move
          </Btn>
        )}
        <Btn onClick={stop}>Stop</Btn>
      </div>
    </>
  );
}
