import { useEffect, useRef, useState, type ReactNode } from 'react';

import { api } from '@/api/client';
import type { Lesson, LessonLine, LessonMove } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';
import { flushAttempts, submitDrill } from '@/features/puzzle/attemptQueue';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { useAsk } from './ask';
import { useCommands } from './commands';
import { DeskBoard } from './DeskBoard';
import { drillHint, drillMove, drillReply, drillShow, drillTurn, startDrill, type Drill } from './drill';
import { focusBoard } from './focus';
import { firstSentences, plural, plyName, unbroken } from './format';
import { Icon } from './Icon';
import { invalidate, reload, useResource } from './resource';
import { firstNote, openingLine, startHere } from './lessonModel';
import { START } from './reviewModel';
import { navigate } from './route';
import { Bits, Blank, Btn, DockHead, Foot, IconBtn, Say, Skeleton, Turn, useDesk, Workspace } from './ui';

const REPLY_MS = 500;

export function LessonScreen({ id }: { readonly id: string }) {
  const key = `lesson:${id}`;
  const { data, error, missing } = useResource(key, () => api.lesson(id));
  if (data && data.lines.length > 0) return <LessonBoard key={id} lesson={data} />;
  return (
    <Workspace dockLabel="Lesson" above={error || data ? null : <Skeleton lines={1} width="180px" />} below={null}>
      <DockHead title="Lesson">
        <Btn icon="arrow-left" onClick={() => navigate({ view: 'openings' })}>
          All lessons
        </Btn>
      </DockHead>
      <div className="panel">
        {error || data ? (
          <Blank
            alert
            title={missing ? 'This lesson is no longer available' : 'Couldn’t load this lesson'}
            detail={missing ? 'Your other lessons are in Openings.' : (error ?? 'It has no lines.')}
            action={
              missing ? (
                <Btn look="primary" icon="arrow-left" onClick={() => navigate({ view: 'openings' })}>All lessons</Btn>
              ) : (
                <Btn look="primary" icon="rotate-ccw" onClick={() => reload(key)}>Try again</Btn>
              )
            }
          />
        ) : (
          <Skeleton lines={6} width="90%" />
        )}
      </div>
    </Workspace>
  );
}

/** The position after each move of a line, the start first. */
function lineFens(line: LessonLine): string[] {
  const fens = [START];
  for (const move of line.moves) fens.push(playUci(fens.at(-1)!, move.uci)?.fen ?? fens.at(-1)!);
  return fens;
}

/** Where the player was when they went to ask the coach, so they can come back to it. */
let left: { readonly lesson: string; readonly line: string; readonly ply: number; readonly drill: Drill | null } | null = null;

function LessonBoard({ lesson }: { readonly lesson: Lesson }) {
  const at = useDesk();
  const practice = usePractice();
  const start = startHere(lesson);
  const { ask } = useAsk();
  const [back] = useState(() => (left?.lesson === lesson.id ? left : null));
  const [lineId, setLineId] = useState(back?.line ?? openingLine(lesson).id);
  const [ply, setPly] = useState(back?.ply ?? 0);
  const [drill, setDrill] = useState<Drill | null>(back?.drill ?? null);
  const [turned, setTurned] = useState(false);
  const line = lesson.lines.find((one) => one.id === lineId) ?? lesson.lines[0]!;
  const fens = lineFens(line);
  const shown = drill ? drill.at : ply;
  const move = shown > 0 ? line.moves[shown - 1]! : null;
  const turn = drill ? drillTurn(drill) : null;
  const hint = drill ? drillHint(drill) : null;
  const orientation = turned ? (lesson.side === 'white' ? 'black' : 'white') : lesson.side;

  const choose = (next: LessonLine) => {
    setLineId(next.id);
    setPly(0);
    setDrill(null);
  };
  const step = (to: number) => {
    if (!drill) setPly(Math.max(0, Math.min(line.moves.length, to)));
  };
  const flip = () => setTurned(!turned);
  const [atStart, atEnd] = [drill !== null || ply === 0, drill !== null || ply >= line.moves.length];
  useCommands([
    { name: 'Start of the line', icon: 'skip-back', key: 'Home', run: () => step(0), off: atStart },
    { name: 'Back one move', icon: 'chevron-left', key: '←', run: () => step(ply - 1), off: atStart },
    { name: 'Forward one move', icon: 'chevron-right', key: '→', run: () => step(ply + 1), off: atEnd },
    { name: 'End of the line', icon: 'skip-forward', key: 'End', run: () => step(line.moves.length), off: atEnd },
    { name: 'Flip the board', icon: 'arrow-down-up', key: 'F', run: flip },
  ]);

  // The other side answers by itself.
  useEffect(() => {
    if (turn !== 'opponent') return undefined;
    const timer = setTimeout(() => setDrill((now) => (now ? drillReply(now) : now)), REPLY_MS);
    return () => clearTimeout(timer);
  }, [turn, drill?.at]);

  // A result that could not be sent last time goes now.
  useEffect(() => {
    left = null;
    void flushAttempts();
  }, []);

  // A finished line counts once.
  const posted = useRef<Drill['line'] | null>(back?.drill && drillTurn(back.drill) === 'done' ? back.drill.line : null);
  useEffect(() => {
    if (!drill || turn !== 'done' || posted.current === drill.line) return;
    posted.current = drill.line;
    void submitDrill({ lesson_id: lesson.id, line_id: drill.line.id, mistakes: drill.mistakes, completed: true }).then(() => invalidate('lesson'));
  }, [drill, turn, lesson.id]);

  const begin = () => {
    posted.current = null;
    focusBoard();
    setDrill(startDrill(line));
  };
  const askCoach = (question: string) => {
    left = { lesson: lesson.id, line: line.id, ply, drill };
    ask(`In the ${lesson.title} lesson, ${question}`, { fen: fens[shown]!, orientation: lesson.side, label: move ? `${plyName(shown, move.san)}, ${lesson.title}` : lesson.title });
  };
  const note = firstNote(line, ply);
  const nextLine = lesson.lines[lesson.lines.indexOf(line) + 1] ?? null;

  return (
    <Workspace
      dockLabel="Lesson"
      above={
        <>
          <b className="nowrap">{lesson.title}</b>
          <small className="push clip" title={line.name}>
            {line.name}
          </small>
        </>
      }
      board={
        <DeskBoard
          fen={fens[shown]!}
          orientation={orientation}
          size={at.board}
          lastMove={move ? { from: move.uci.slice(0, 2), to: move.uci.slice(2, 4) } : null}
          interactive={turn === 'you'}
          onMove={(uci) => drill && setDrill(drillMove(drill, uci))}
          shakeKey={drill?.mistakes ?? 0}
          arrows={hint ? [{ ...hint, tone: 'good' }] : undefined}
        />
      }
      below={
        <>
          <div className="row">
            <Turn fen={fens[shown]!} />
            {move ? <small>{plyName(shown, move.san)}</small> : null}
          </div>
          <div className="tools">
            <IconBtn icon="skip-back" label="Start of the line" hotkey="Home" disabled={atStart} onClick={() => step(0)} />
            <IconBtn icon="chevron-left" label="Back one move" hotkey="←" disabled={atStart} onClick={() => step(ply - 1)} />
            <IconBtn icon="chevron-right" label="Forward one move" hotkey="→" disabled={atEnd} onClick={() => step(ply + 1)} />
            <IconBtn icon="arrow-down-up" label="Flip the board" hotkey="F" onClick={flip} />
          </div>
        </>
      }
    >
      <DockHead title="Lesson">
        <Btn icon="arrow-left" onClick={() => navigate({ view: 'openings' })}>
          All lessons
        </Btn>
      </DockHead>
      {drill ? (
        <DrillPanel
          drill={drill}
          next={nextLine}
          onAgain={begin}
          onNext={() => {
            if (nextLine) choose(nextLine);
          }}
          onShow={() => {
            focusBoard();
            setDrill(drillShow(drill));
          }}
          onAsk={askCoach}
          onLeave={() => {
            focusBoard();
            setDrill(null);
            setPly(0);
          }}
        />
      ) : (
        <>
          <div className="panel">
            {ply === 0 ? <Intro lesson={lesson} line={line} /> : <MoveNote move={move!} ply={ply} />}
            <LineMoves line={line} cell={(one, index) => (
              <button
                key={index}
                type="button"
                className={`san${one.note ? ' noted' : ''}`}
                aria-current={index + 1 === ply ? 'step' : undefined}
                onClick={() => step(index + 1)}
              >
                {one.san}
              </button>
            )} />
            <Btn
              look="outline"
              icon="message-circle"
              onClick={() => askCoach(move ? `what is the idea of ${plyName(ply, move.san)}?` : `what is the plan in the line "${line.name}"?`)}
            >
              Ask the coach
            </Btn>
            <details>
              <summary>
                <Icon name="chevron-right" />
                About this opening
              </summary>
              <p>{unbroken(lesson.intro)}</p>
              {lesson.your_record ? <Record lesson={lesson} /> : null}
            </details>
            <section className="group">
              <h3>Lines</h3>
              {lesson.lines.map((one) => (
                <button key={one.id} type="button" className="story" aria-pressed={one.id === line.id} onClick={() => choose(one)}>
                  <span className="grow">{one.name}</span>
                  <small>
                    {one.drills > 0
                      ? one.last_mistakes === 0
                        ? 'No slips'
                        : plural(one.last_mistakes ?? 0, 'slip')
                      : one.id === start?.line.id
                        ? 'Start here'
                        : 'Not drilled'}
                  </small>
                </button>
              ))}
            </section>
          </div>
          <Foot key="lesson">
            {note === null ? null : (
              <Btn onClick={() => step(note)}>
                Next note
              </Btn>
            )}
            {lesson.puzzle_set_id ? (
              <Btn
                onClick={() => {
                  practice.openSet(lesson.puzzle_set_id!);
                  navigate({ view: 'solve', set: lesson.puzzle_set_id! });
                }}
              >
                Puzzles
              </Btn>
            ) : null}
            <Btn look="primary" icon="play" onClick={begin}>
              Play from memory
            </Btn>
          </Foot>
        </>
      )}
    </Workspace>
  );
}

/** What to learn first when the player's own games say so, or else what the opening is about. */
function Intro({ lesson, line }: { readonly lesson: Lesson; readonly line: LessonLine }) {
  const start = startHere(lesson);
  if (start?.line.id !== line.id) {
    return (
      <Say steady title={lesson.title}>
        <p>{unbroken(firstSentences(lesson.intro, 2))}</p>
      </Say>
    );
  }
  return (
    <Say steady title={`Learn ${plyName(start.ply, start.move.san)}`}>
      <p>
        {`You played ${plyName(start.ply, start.leave.move.san)} here in ${plural(start.leave.games, 'game')}.`} {unbroken(start.move.note ?? '')}
      </p>
    </Say>
  );
}

const SOURCE = { book: 'Book move', games: 'What you meet most often', engine: 'Stockfish’s choice' } as const;

function MoveNote({ move, ply }: { readonly move: LessonMove; readonly ply: number }) {
  return (
    <Say steady title={plyName(ply, move.san)}>
      {move.note ? <p>{unbroken(move.note)}</p> : null}
      <Bits>
        <span>{move.by === 'you' ? 'Your move' : 'Their move'}</span>
        <span>{SOURCE[move.source]}</span>
        <span>Your win chance {Math.round(move.win)}%</span>
        {move.games > 0 ? <span>{`Played in ${Math.round((move.popularity ?? 0) * move.games)} of your ${plural(move.games, 'game')} from here`}</span> : null}
      </Bits>
    </Say>
  );
}

/** A line in numbered rows, each move drawn by `cell`. */
function LineMoves({ line, label, cell }: { readonly line: LessonLine; readonly label?: string; readonly cell: (move: LessonMove, index: number) => ReactNode }) {
  return (
    <div className="lesson-line" role="group" aria-label={label ?? line.name}>
      {line.moves.map((move, index) => [index % 2 === 0 ? <small key={`n${index}`}>{index / 2 + 1}.</small> : null, cell(move, index)])}
    </div>
  );
}

function Record({ lesson }: { readonly lesson: Lesson }) {
  const record = lesson.your_record!;
  return (
    <>
      <p>
        {`You have played it in ${plural(record.games, 'game')}: ${record.wins} won, ${record.draws} drawn, ${record.losses} lost.`}
      </p>
      {record.leaves.map((leave) => {
        const ply = (Number(leave.fen.split(' ')[5]) - 1) * 2 + (leave.fen.split(' ')[1] === 'b' ? 2 : 1);
        return (
          <p key={`${leave.fen}${leave.move.uci}`}>
            {leave.by === 'you' ? 'You' : 'They'} left the lesson with {plyName(ply, leave.move.san)} in {plural(leave.games, 'game')}. The lesson plays {leave.lesson_moves.map((one) => one.san).join(' or ')}.
          </p>
        );
      })}
    </>
  );
}

function DrillPanel(props: {
  readonly drill: Drill;
  readonly next: LessonLine | null;
  readonly onAgain: () => void;
  readonly onNext: () => void;
  readonly onShow: () => void;
  readonly onAsk: (question: string) => void;
  readonly onLeave: () => void;
}) {
  const { drill } = props;
  const { line } = drill;
  const turn = drillTurn(drill);
  const yours = line.moves.filter((move) => move.by === 'you').length;
  const done = line.moves.slice(0, drill.at).filter((move) => move.by === 'you').length;
  const last = drill.at > 0 ? line.moves.slice(0, drill.at).findLast((move) => move.by === 'you') : undefined;
  const over = turn === 'done';
  const fens = lineFens(line);
  const slips = Object.entries(drill.slips).map(([at, uci]) => ({ at: Number(at), san: uci && (playUci(fens[Number(at)]!, uci)?.san ?? uci) }));
  const marked = new Set(slips.map((slip) => slip.at));
  const mine = line.moves[0]!.by === 'you' ? 'White' : 'Black';
  const theirs = mine === 'White' ? 'Black' : 'White';
  const hint = drillHint(drill) !== null;
  const theirMove = drill.at > 0 && line.moves[drill.at - 1]!.by === 'opponent' ? `They played ${plyName(drill.at, line.moves[drill.at - 1]!.san)}. ` : '';
  const tried = drill.wrong ? plyName(drill.at + 1, playUci(fens[drill.at]!, drill.wrong)?.san ?? drill.wrong) : '';
  return (
    <>
      <div className="panel">
        <div className="intro" role="status">
          <div className="between">
            <h2>Play from memory</h2>
            <small>{`${done} of ${plural(yours, 'move')}`}</small>
          </div>
          <p>
            {over ? 'You reached the end of the line.' : turn === 'you' ? `${theirMove || `${mine} to move. `}Play ${done === 0 ? 'your first' : 'your next'} move.` : `${theirs} answers by itself.`}
          </p>
        </div>
        {over ? (
          <Say steady title={drill.mistakes === 0 ? 'No mistakes' : plural(drill.mistakes, 'mistake')}>
            {slips.length === 0 ? <p>You played every move of the line from memory.</p> : null}
            {slips.map((slip) => (
              <p key={slip.at}>
                {slip.san ? `You tried ${plyName(slip.at + 1, slip.san)}.` : 'You asked for a move.'} The line plays <strong>{plyName(slip.at + 1, line.moves[slip.at]!.san)}</strong>.
              </p>
            ))}
          </Say>
        ) : hint ? (
          <Say steady title={`The move is ${plyName(drill.at + 1, line.moves[drill.at]!.san)}`}>
            <p>Play it on the board to go on.</p>
          </Say>
        ) : drill.wrong ? (
          <Say steady title="Try again">
            <p>{`The lesson doesn’t play ${tried} here.`}</p>
          </Say>
        ) : last ? (
          <Say steady title={plyName(line.moves.indexOf(last) + 1, last.san)}>
            <p>{unbroken(last.note ?? 'That’s the move.')}</p>
          </Say>
        ) : (
          <Say steady title={line.name}>
            <p>{`Find the ${plural(yours, 'move')} you play. The other side answers by itself.`}</p>
          </Say>
        )}
        {/* A move still to come is an empty cell: how many there are is no secret, what they are is. */}
        <LineMoves
          line={line}
          label={`${drill.at} of ${plural(line.moves.length, 'move')} on the board`}
          cell={(move, index) => (
            <span
              key={index}
              className={index >= drill.at ? `open${index === drill.at ? ' next' : ''}` : marked.has(index) ? 'slip' : undefined}
              aria-current={index === drill.at - 1 ? 'step' : undefined}
              aria-label={index >= drill.at ? 'still to come' : undefined}
              role={index >= drill.at ? 'img' : undefined}
            >
              {index >= drill.at ? null : move.san}
            </span>
          )}
        />
        <Btn
          look="outline"
          icon="message-circle"
          onClick={() => props.onAsk(tried ? `why is ${tried} not the move here?` : over ? 'what should I remember from this line?' : 'what should I look for in this position?')}
        >
          Ask the coach
        </Btn>
      </div>
      <Foot key={over ? 'over' : 'drill'}>
        <Btn icon="arrow-left" onClick={props.onLeave}>
          Back to lesson
        </Btn>
        {over ? (
          <Btn look={props.next ? 'plain' : 'primary'} icon="rotate-ccw" onClick={props.onAgain}>
            Play it again
          </Btn>
        ) : (
          <Btn look="outline" className="push" icon="eye" disabled={turn !== 'you' || hint} onClick={props.onShow}>
            Show the move
          </Btn>
        )}
        {over && props.next ? (
          <Btn look="primary" icon="chevron-right" tip={props.next.name} onClick={props.onNext}>
            Next line
          </Btn>
        ) : null}
      </Foot>
    </>
  );
}
