import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { api } from '@/api/client';
import type { Lesson, LessonLine, LessonMove } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { DeskBoard } from './DeskBoard';
import { drillHint, drillMove, drillReply, drillTurn, startDrill, type Drill } from './drill';
import { plural, plyName } from './format';
import { MoveTable } from './MoveTable';
import { invalidate, reload, useResource } from './resource';
import { START } from './reviewModel';
import { navigate } from './route';
import { Blank, Btn, DockHead, IconBtn, Skeleton, Tag, Turn, useDesk, Workspace } from './ui';

const REPLY_MS = 500;

export function LessonScreen({ id }: { readonly id: string }) {
  const key = `lesson:${id}`;
  const { data, error, missing } = useResource(key, () => api.lesson(id));
  const at = useDesk();
  if (data && data.lines.length > 0) return <LessonBoard key={id} lesson={data} />;
  return (
    <Workspace
      dockLabel="Lesson"
      above={<Skeleton lines={1} width="180px" />}
      below={null}
      board={<div className="board board-empty" style={{ width: at.board, height: at.board }} />}
    >
      <DockHead title="Lesson">
        <Btn look="link" onClick={() => navigate({ view: 'openings' })}>
          All lessons
        </Btn>
      </DockHead>
      <div className="dock-body pad">
        {error || data ? (
          <Blank
            alert
            title={missing ? 'This lesson is gone' : 'Couldn’t load this lesson'}
            detail={error ?? 'It has no lines.'}
            action={missing ? undefined : <Btn look="primary" icon="refresh" onClick={() => reload(key)}>Try again</Btn>}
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

function LessonBoard({ lesson }: { readonly lesson: Lesson }) {
  const at = useDesk();
  const practice = usePractice();
  const [lineId, setLineId] = useState(lesson.lines[0]!.id);
  const [ply, setPly] = useState(0);
  const [drill, setDrill] = useState<Drill | null>(null);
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
  useStepKeys(ply, drill === null, step);

  // The other side answers by itself.
  useEffect(() => {
    if (turn !== 'opponent') return undefined;
    const timer = setTimeout(() => setDrill((now) => (now ? drillReply(now) : now)), REPLY_MS);
    return () => clearTimeout(timer);
  }, [turn, drill?.at]);

  // A finished line counts once.
  const posted = useRef<Drill['line'] | null>(null);
  useEffect(() => {
    if (!drill || turn !== 'done' || posted.current === drill.line) return;
    posted.current = drill.line;
    api.postLessonProgress({ lesson_id: lesson.id, line_id: drill.line.id, mistakes: drill.mistakes, completed: true }).then(
      () => invalidate('lesson'),
      () => undefined,
    );
  }, [drill, turn, lesson.id]);

  const begin = () => {
    posted.current = null;
    setDrill(startDrill(line));
  };
  const nextLine = lesson.lines[lesson.lines.indexOf(line) + 1] ?? null;

  return (
    <Workspace
      dockLabel="Lesson"
      above={
        <>
          <b className="stage-title clip">{lesson.title}</b>
          <Tag>{drill ? 'From memory' : line.name}</Tag>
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
            {move ? <b className="muted move-name">{plyName(shown, move.san)}</b> : null}
          </div>
          <div className="controls">
            <IconBtn icon="reset" label="Start of the line" disabled={drill !== null || ply === 0} onClick={() => step(0)} />
            <IconBtn icon="left" label="Back one move" disabled={drill !== null || ply === 0} onClick={() => step(ply - 1)} />
            <IconBtn icon="right" label="Forward one move" disabled={drill !== null || ply >= line.moves.length} onClick={() => step(ply + 1)} />
            <IconBtn icon="flip" label="Flip the board" onClick={() => setTurned(!turned)} />
          </div>
        </>
      }
    >
      <DockHead title="Lesson">
        <Btn look="link" onClick={() => navigate({ view: 'openings' })}>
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
          onLeave={() => {
            setDrill(null);
            setPly(0);
          }}
        />
      ) : (
        <>
          <div className="dock-body pad stack">
            {ply === 0 ? <p>{lesson.intro}</p> : <MoveNote move={move!} ply={ply} />}
            <div className="field">
              <span className="field-label">Lines</span>
              <div className="lines">
                {lesson.lines.map((one) => (
                  <button key={one.id} type="button" className={`line${one.id === line.id ? ' line-on' : ''}`} aria-pressed={one.id === line.id} onClick={() => choose(one)}>
                    <span className="grow clip">{one.name}</span>
                    <small className={one.drills > 0 && one.last_mistakes === 0 ? 'good' : ''}>
                      {one.drills === 0 ? 'Not drilled' : one.last_mistakes === 0 ? 'Last time: no mistakes' : `Last time: ${plural(one.last_mistakes ?? 0, 'mistake')}`}
                    </small>
                  </button>
                ))}
              </div>
            </div>
            <LineMoves line={line} ply={ply} onSeek={step} />
            {ply === 0 && lesson.your_record ? <Record lesson={lesson} /> : null}
          </div>
          <div className="dock-foot">
            <Btn look="primary" icon="play" className={lesson.puzzle_set_id ? '' : 'full'} onClick={begin}>
              Play it from memory
            </Btn>
            {lesson.puzzle_set_id ? (
              <Btn
                icon="puzzles"
                onClick={() => {
                  practice.openSet(lesson.puzzle_set_id!);
                  navigate({ view: 'solve', set: lesson.puzzle_set_id! });
                }}
              >
                Lesson puzzles
              </Btn>
            ) : null}
          </div>
        </>
      )}
    </Workspace>
  );
}

function useStepKeys(ply: number, on: boolean, step: (to: number) => void) {
  const latest = useRef({ ply, step });
  useLayoutEffect(() => {
    latest.current = { ply, step };
  });
  useEffect(() => {
    if (!on) return undefined;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest('input, textarea, select')) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      latest.current.step(latest.current.ply + (event.key === 'ArrowLeft' ? -1 : 1));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [on]);
}

const SOURCE = { book: 'A book move', games: 'What you meet most often', engine: 'Stockfish’s choice' } as const;

function MoveNote({ move, ply }: { readonly move: LessonMove; readonly ply: number }) {
  return (
    <div className="move-note" key={ply}>
      <h2>
        {plyName(ply, move.san)} <span className="small">{move.by === 'you' ? 'Your move' : 'Their move'}</span>
      </h2>
      {move.note ? <p>{move.note}</p> : null}
      <small>
        {SOURCE[move.source]} · Your win chance {Math.round(move.win)}%
        {move.games > 0 ? ` · Seen here in ${plural(move.games, 'of your games', 'of your games')}` : ''}
      </small>
    </div>
  );
}

function LineMoves({ line, ply, onSeek }: { readonly line: LessonLine; readonly ply: number; readonly onSeek: (ply: number) => void }) {
  return (
    <div className="field">
      <span className="field-label">{line.name}</span>
      <div className="line-moves">
        {line.moves.map((move, index) => (
          <button
            key={index}
            type="button"
            className={`token${index + 1 === ply ? ' token-on' : ''}${move.note ? ' token-note' : ''}`}
            aria-current={index + 1 === ply ? 'step' : undefined}
            onClick={() => onSeek(index + 1)}
          >
            {index % 2 === 0 ? <span className="muted">{index / 2 + 1}.</span> : null}
            {move.san}
          </button>
        ))}
      </div>
    </div>
  );
}

function Record({ lesson }: { readonly lesson: Lesson }) {
  const record = lesson.your_record!;
  return (
    <div className="card">
      <span className="field-label">Your games in this opening</span>
      <p>
        {plural(record.games, 'game')}: {record.wins} won, {record.draws} drawn, {record.losses} lost.
      </p>
      {record.leaves.map((leave) => {
        const ply = (Number(leave.fen.split(' ')[5]) - 1) * 2 + (leave.fen.split(' ')[1] === 'b' ? 2 : 1);
        return (
          <small key={`${leave.fen}${leave.move.uci}`}>
            {leave.by === 'you' ? 'You' : 'They'} left the lesson with {plyName(ply, leave.move.san)} in {plural(leave.games, 'game')}. The lesson plays {leave.lesson_moves.map((one) => one.san).join(' or ')}.
          </small>
        );
      })}
    </div>
  );
}

function DrillPanel(props: {
  readonly drill: Drill;
  readonly next: LessonLine | null;
  readonly onAgain: () => void;
  readonly onNext: () => void;
  readonly onLeave: () => void;
}) {
  const { drill } = props;
  const { line } = drill;
  const turn = drillTurn(drill);
  const yours = line.moves.filter((move) => move.by === 'you').length;
  const done = line.moves.slice(0, drill.at).filter((move) => move.by === 'you').length;
  const last = drill.at > 0 ? line.moves.slice(0, drill.at).findLast((move) => move.by === 'you') : undefined;
  const over = turn === 'done';
  const status = over
    ? drill.mistakes === 0
      ? 'No mistakes'
      : `Finished with ${plural(drill.mistakes, 'mistake')}`
    : drill.wrong
      ? drillHint(drill)
        ? 'The arrow shows the move. Play it to go on.'
        : 'Not the lesson’s move. Try again.'
      : turn === 'opponent'
        ? 'That’s the move.'
        : done === 0
          ? 'Play your first move.'
          : 'Your move.';
  const tone = over ? (drill.mistakes === 0 ? ' solve-good' : '') : drill.wrong ? ' solve-bad' : turn === 'opponent' ? ' solve-good' : '';
  return (
    <>
      <div className="dock-body pad stack">
        <div className="pips" role="img" aria-label={`${done} of ${yours} moves`}>
          {Array.from({ length: yours }, (_, index) => (
            <i key={index} className={`pip pip-${index < done ? 'first' : 'open'}${index === done ? ' pip-now' : ''}`} />
          ))}
        </div>
        <div>
          <h2>{line.name}</h2>
          <p className="muted">{over ? 'You played it to the end.' : 'You play your side. The replies come by themselves.'}</p>
        </div>
        <p className={`solve-status${tone}`} role="status">
          {status}
        </p>
        {last?.note ? <p className="explain">{last.note}</p> : null}
        {drill.at > 0 ? <MoveTable start={START} sans={line.moves.slice(0, drill.at).map((move) => move.san)} /> : null}
      </div>
      {over ? (
        <div className="dock-foot">
          {props.next ? (
            <Btn look="primary" iconEnd="next" className="full" onClick={props.onNext}>
              {`Next: ${props.next.name}`}
            </Btn>
          ) : null}
          <Btn look={props.next ? 'fill' : 'primary'} icon="reset" onClick={props.onAgain}>
            Play it again
          </Btn>
          <Btn icon="openings" onClick={props.onLeave}>
            Back to the lesson
          </Btn>
        </div>
      ) : (
        <div className="dock-foot">
          <Btn className="full" icon="openings" onClick={props.onLeave}>
            Stop and look at the line
          </Btn>
        </div>
      )}
    </>
  );
}
