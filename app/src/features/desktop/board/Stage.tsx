// The board on show and the rows around it: who has the move, what the board is about, its moves, and its buttons.
import { useEffect, useState } from 'react';

import type { AiGame, GameReview } from '@/api/types';

import { evaluationFor, useAppearance } from '../appearance';
import { act, factsOf } from '../drive/acts';
import { draw, flip, goPart, goTo, pause, playOnBoard, stepTo, takePieces } from '../drive/actions';
import { useAiGame, usePlayer, useReview } from '../drive/data';
import { useEvaluation } from '../drive/useEvaluation';
import { gradeOf, type Grade } from '../reviewModel';
import { shownFen, shownLine, shownMove } from '../store/line';
import type { Board, Line as Moves } from '../store/model';
import { canMove } from '../store/moves';
import { owesMove } from '../store/play';
import { conceals, controllerOf, isLoading, stripOf, type Fact } from '../store/status';
import { drillOf, sessionOf } from '../store/subjects';
import { useBoard } from '../store/workspace';
import { controlsOf } from './controlTable';
import { DeskBoard } from './DeskBoard';
import { Drive } from './Drive';
import { EvalBar } from './EvalBar';
import { Line } from './Line';
import { overlayOf } from './overlay';
import { usePen } from './pen';
import { gradesFor, pliesOf, sentenceFor } from './plies';
import { Chapters, Graph, Pips, Slot } from './Slot';
import { chaptersOf, courseOfAiGame, courseOfGame, pipsOf, slotOf } from './slots';
import { Strip } from './Strip';

/** The buttons of the board on show. A phone on its side has them over the talk. */
export function Controls() {
  const board = useBoard();
  return <Drive row={controlsOf(board, factsOf(board, useReview(board).data))} onAct={act} onTurn={flip} />;
}

export function Stage({ size }: { readonly size: number }) {
  const board = useBoard();
  const look = useAppearance();
  const pen = usePen();
  const evaluation = useEvaluation();
  const review = useReview(board).data;
  const ai = useAiGame(board).data;
  const level = usePlayer().data?.level.name ?? null;

  const fen = shownFen(board);
  const who = controllerOf(board);
  const strip = stripOf(board, { review, ai });
  const fact = useFact(strip.right === 'engine' ? null : strip.right);
  const hidden = conceals(board);
  const shown = evaluationFor(look, level);
  const label = ai && !board.show && !board.trial ? (ai.moves[board.line.cursor - 1]?.label ?? null) : null;
  const engine = look.arrows && !hidden && !board.show ? evaluation.lines.flatMap((line) => (line.moves[0] ? [line.moves[0].uci] : [])) : [];
  const marks = overlayOf(board, { fen, review, label, engine });
  const tried = board.subject.kind === 'note' ? board.subject.tries : (sessionOf(board)?.puzzle?.wrongCount ?? 0) + (drillOf(board)?.mistakes ?? 0);
  const line = lineOn(board);
  const labels = (ai?.moves ?? []).map((move): Grade | null => (move.label ? gradeOf({ label: move.label, mark: null }) : null));
  return (
    <>
      <Strip
        who={{ text: strip.left, side: strip.side, sign: strip.who === 'coach' }}
        fact={fact}
        evaluation={strip.right === 'engine' && !hidden ? evaluation : null}
        shown={shown}
      />
      <div className="play">
        <EvalBar cp={evaluation.cp} orientation={board.orientation} hidden={hidden || shown === 'off' || isLoading(board)} />
        <DeskBoard
          // Each board has its own selection and marks, and one does not glide into another.
          key={board.id}
          fen={isLoading(board) ? null : fen}
          orientation={board.orientation}
          size={size}
          lastMove={shownMove(board)}
          interactive={canMove(board)}
          onMove={playOnBoard}
          ahead={waitsFor(board)}
          frame={who === 'you' ? null : who}
          grade={marks.grade}
          arrows={marks.arrows}
          squares={marks.squares}
          refused={tried}
          drawing={board.drawn}
          onDraw={draw}
          pen={pen}
          // A hand on the board stops the coach, and the pieces are the player's.
          onTouch={() => (who === 'coach' ? takePieces() : pause())}
        />
      </div>
      <About board={board} review={review} ai={ai} />
      <div className="track">
        <Line plies={pliesOf(line, gradesFor(board, review, labels))} at={line.cursor} sentence={sentenceFor(board)} onPick={stepTo} />
        <Controls />
      </div>
    </>
  );
}

/** The moves under the board: those of whatever is on it. */
function lineOn(board: Board): Moves {
  const { show } = board;
  if (!show) return shownLine(board);
  return { start: show.start, moves: show.steps.map(({ uci, san, fen }) => ({ uci, san, fen, by: 'coach', note: null })), cursor: show.at };
}

/** The player's colour while the other side thinks, so that a move can be lined up. */
function waitsFor(board: Board) {
  if (board.trial || board.show) return null;
  const { subject } = board;
  const theirs = owesMove(board) || (subject.kind === 'ai' && subject.status === 'playing' && board.line.moves.some((move) => move.by === 'me'));
  return theirs && board.line.cursor === board.line.moves.length ? board.side : null;
}

function About({ board, review, ai }: { readonly board: Board; readonly review: GameReview | null; readonly ai: AiGame | null }) {
  const { subject, line } = board;
  const kind = slotOf(board);
  if (!kind) return null;
  const course = subject.kind === 'game' ? review && courseOfGame(review) : ai && courseOfAiGame(ai);
  return (
    <div className="track">
      <Slot>
        {subject.kind === 'walk' && subject.walk ? <Chapters chapters={chaptersOf(subject.walk)} onGo={goPart} /> : null}
        {kind === 'graph' && course ? <Graph course={course} ply={line.cursor} onSeek={goTo} /> : null}
        {subject.kind === 'puzzles' && subject.session ? <Pips {...pipsOf(subject.session)} /> : null}
      </Slot>
    </div>
  );
}

/** A fact in words, with how long it has been going on. */
function useFact(fact: Fact | null): string | null {
  const [now, setNow] = useState(Date.now);
  const since = fact?.since ?? null;
  useEffect(() => {
    if (!since) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  if (!fact || !since) return fact?.says ?? null;
  const seconds = Math.round((now - Date.parse(since)) / 1000);
  return seconds > 0 ? `${fact.says} for ${seconds} s` : fact.says;
}
