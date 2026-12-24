// The board on show and the rows around it: who has the move, what the board is about, its moves, and its buttons.
import { useEffect, useState, useSyncExternalStore } from 'react';

import type { AiGame, GameReview } from '@/api/types';

import { evaluationFor, linesOver, useAppearance } from '../appearance';
import { act, factsOf } from '../drive/acts';
import { draw, flip, goPart, goTo, pause, playOnBoard, stepTo } from '../drive/actions';
import { useAiGame, useFailed, useGone, usePlayer, useReview } from '../drive/data';
import type { Evaluation } from '../drive/evaluation';
import { useEvaluation } from '../drive/useEvaluation';
import { analysisOf, engine, useEngine } from '../engine/engine';
import { gradeOf, type Grade } from '../reviewModel';
import { pointOf } from '../store/layers';
import { shownFen, shownMove } from '../store/line';
import type { Board } from '../store/model';
import { canMove } from '../store/moves';
import { isGame, playFen } from '../store/play';
import { conceals, controllerOf, isLoading, isPicture, NO_STOCKFISH, stripOf, type Fact } from '../store/status';
import { isUnsolved, sessionOf } from '../store/subjects';
import { useBoard, useWorkspace } from '../store/workspace';
import { controlsOf } from './controlTable';
import { DeskBoard } from './DeskBoard';
import { Drive } from './Drive';
import { EvalBar } from './EvalBar';
import { Line } from './Line';
import { aheadOf, courseOn, lasting, lineOn, refusedOf, solvedOf } from './onShow';
import { overlayOf } from './overlay';
import { Clocks } from './play/Clocks';
import { saidOn, type Said } from './said';
import { useRefusal } from './play/useRefusal';
import { usePen } from './pen';
import { gradesFor, pliesOf, sentenceFor } from './plies';
import { Chapters, Graph, Pips, Slot } from './Slot';
import { chaptersOf, courseOfAiGame, courseOfGame, pipsOf, pipsToCome, slotOf } from './slots';
import { listenForTouch } from './sound';
import { Lines, Strip } from './Strip';

/** The buttons of the board on show. A phone on its side has them over the talk. */
export function Controls() {
  const board = useBoard();
  const { data: ai } = useAiGame(board);
  const review = useReview(board).data;
  const gone = useGone(board);
  const failed = useFailed(board) !== null;
  // A board that only shows what a page says has nothing to go through.
  if (board.caption && board.retry === null && !board.trial && !board.show && !failed) return null;
  return <Drive row={controlsOf(board, factsOf(board, review, gone, failed))} names={ai && { white: ai.white.name, black: ai.black.name }} onAct={act} onTurn={flip} />;
}

const startAgain = () => engine.retry();

export function Stage({ size }: { readonly size: number }) {
  const board = useBoard();
  const { library } = useWorkspace();
  const review = useReview(board).data;
  const ai = useAiGame(board).data;
  const gone = useGone(board);
  const failed = useFailed(board);
  const evaluation = useEvaluation();
  const level = usePlayer().data?.level.name ?? null;
  const look = useAppearance();
  const shown = evaluationFor(look, level);
  const hidden = conceals(board) || isPicture(board, library);
  useEffect(listenForTouch, []);

  const down = useEngine().status === 'failed';
  const strip = stripOf(board, { review, ai, gone, failed, down, left: library === 'lessons' });
  const fact = useFact(strip.right === 'engine' ? null : strip.right);
  const session = isUnsolved(board) ? sessionOf(board) : null;
  const [refusal, refuse] = useRefusal(shownFen(board));
  const clock = board.subject.kind === 'play' && isGame(board) ? board.subject.clock : null;
  const over = linesOver(look, level) > 0;
  // Somebody who is not told in numbers has a lesson to follow, and no use for who mates in 9.
  const said = strip.right === 'engine' && !hidden && !(shown === 'words' && board.subject.kind === 'walk') ? evaluation : null;
  // Where the words at the right say that Stockfish did not start, it is started again from beside them.
  const stalled = strip.right === NO_STOCKFISH || (said !== null && shown !== 'off' && said.cp === null && said.status === 'failed');
  return (
    <>
      {over ? <Lines evaluation={said} /> : null}
      <Strip
        who={refusal === null ? { text: strip.left, side: strip.side, sign: strip.who === 'coach' } : { text: refusal }}
        fact={fact}
        place={!session ? null : board.trial || board.show ? '' : session.set.puzzles.length > 1 ? pipsOf(session).count : null}
        clocks={clock && !stalled ? <Clocks clock={clock} fen={playFen(board)} /> : null}
        evaluation={said}
        shown={shown}
        over={over}
        onAgain={stalled ? startAgain : null}
      />
      <div className="play">
        <EvalBar cp={hidden ? null : evaluation.cp} orientation={board.orientation} hidden={hidden || shown === 'off' || isLoading(board)} />
        <Position board={board} review={review} ai={ai} evaluation={evaluation} hidden={hidden} gone={gone} size={size} onRefuse={refuse} />
      </div>
      <Moves board={board} review={review} ai={ai} said={saidOn(board, strip)} />
    </>
  );
}

/** The board itself, with what is drawn on it. */
function Position({ board, review, ai, evaluation, hidden, gone, size, onRefuse }: {
  readonly board: Board;
  readonly review: GameReview | null;
  readonly ai: AiGame | null;
  readonly evaluation: Evaluation;
  /** What Stockfish thinks of it is kept from the player. */
  readonly hidden: boolean;
  /** What it is about is no longer there, so a move would be an answer to nobody. */
  readonly gone: boolean;
  readonly size: number;
  readonly onRefuse: (says: string) => void;
}) {
  const { arrows } = useAppearance();
  const pen = usePen();
  const fen = shownFen(board);
  const who = controllerOf(board);
  // The best moves as one word: Stockfish says something new many times a second, and seldom another move.
  const best = arrows && !board.show && !isLoading(board) && !hidden ? evaluation.lines.flatMap((line) => line.moves[0]?.uci ?? []).join(' ') : '';
  const label = ai && !board.show && !board.trial ? (ai.moves[board.line.cursor - 1]?.label ?? null) : null;
  const over = overlayOf(board, { fen, review, label, engine: best ? best.split(' ') : [] });
  const ahead = aheadOf(board, ai);
  return (
    <DeskBoard
      // Each board has its own selection and marks, and one does not glide into another.
      key={board.id}
      fen={isLoading(board) ? null : fen}
      orientation={board.orientation}
      size={size}
      lastMove={shownMove(board)}
      course={courseOn(board)}
      solved={solvedOf(board)}
      interactive={!gone && ahead === null && canMove(board)}
      onMove={playOnBoard}
      ahead={ahead}
      frame={gone || who === 'you' ? null : who}
      grade={over.grade}
      arrows={over.arrows}
      squares={over.squares}
      refused={refusedOf(board)}
      onRefuse={onRefuse}
      drawing={board.drawn}
      onDraw={draw}
      pen={pen}
      // A hand on the board stops what plays by itself, and the pieces are the player's. A game between others goes on.
      onTouch={() => {
        if (board.show?.playing || board.runs || (board.subject.kind === 'walk' && board.subject.going)) pause();
      }}
    />
  );
}

/** Words that are read out again although they are the same. */
const again = (words: string, count: number) => (words && count % 2 === 1 ? `${words}\u00a0` : words);

/** What the board is about, its moves and the buttons. */
function Moves({ board, review, ai, said }: { readonly board: Board; readonly review: GameReview | null; readonly ai: AiGame | null; readonly said: Said }) {
  // The line, the graph and the parts say where they are when the keyboard moves along them, so it is not said twice.
  const [reading, setReading] = useState(false);
  const line = lineOn(board);
  const labels = (ai?.moves ?? []).map((move): Grade | null => (move.label ? gradeOf({ label: move.label, mark: null }) : null));
  return (
    <div className="track">
      <div onFocus={() => setReading(true)} onBlur={() => setReading(false)}>
        <About board={board} review={review} ai={ai} />
        <Line plies={board.caption && !board.trial && !board.show ? [] : pliesOf(line, gradesFor(board, review, labels))} at={line.cursor} point={board.show && pointOf(board.show)} sentence={sentenceFor(board)} onPick={stepTo} />
      </div>
      <Controls />
      <span className="sr-only" aria-live={reading ? 'off' : 'polite'}>
        {/* Each of the two is of its own, so that only what is new is read out. The same words about another move, or
            about another wrong one, are said again. */}
        <span>{isLoading(board) ? '' : again(said.news, line.cursor)}</span> <span>{isLoading(board) ? '' : again(said.asks, refusedOf(board))}</span>
      </span>
    </div>
  );
}

function About({ board, review, ai }: { readonly board: Board; readonly review: GameReview | null; readonly ai: AiGame | null }) {
  const { subject, line } = board;
  switch (slotOf(board)) {
    case null:
      return null;
    case 'chapters':
      return <Slot>{subject.kind === 'walk' && subject.walk ? <Chapters chapters={chaptersOf(subject.walk)} onGo={goPart} /> : null}</Slot>;
    case 'pips':
      return <Slot>{subject.kind !== 'puzzles' ? null : subject.session ? <Pips {...pipsOf(subject.session)} /> : subject.waits ? <Pips {...pipsToCome(subject.count)} /> : null}</Slot>;
    case 'graph':
      if (subject.kind === 'ai') return <Slot>{ai ? <AiGraph board={board} ai={ai} /> : null}</Slot>;
      return <Slot>{review && review.moves.length > 0 ? <Graph course={courseOfGame(review)} orientation={board.orientation} ply={line.cursor} onSeek={goTo} /> : null}</Slot>;
  }
}

/** A game that is still going on has only what Stockfish has found here. */
function AiGraph({ board, ai }: { readonly board: Board; readonly ai: AiGame }) {
  const engine = useEngine();
  const { lines } = useAppearance();
  const { moves, cursor } = board.line;
  // Who plays in it is not told how they stand.
  const found = conceals(board) ? [] : moves.map(({ fen }) => (analysisOf(engine, fen, lines) ?? analysisOf(engine, fen))?.lines[0]?.cp ?? null);
  return <Graph course={courseOfAiGame(ai, found)} orientation={board.orientation} ply={cursor} onSeek={goTo} />;
}

function often(tick: () => void) {
  const timer = setInterval(tick, 250);
  return () => clearInterval(timer);
}
const never = () => () => undefined;

/** A fact in words, with how long it has been going on. */
function useFact(fact: Fact | null): string | null {
  const since = fact?.since ? Date.parse(fact.since) : null;
  const seconds = () => (since === null ? 0 : Math.max(0, Math.floor((Date.now() - since) / 1000)));
  const lasts = useSyncExternalStore(since === null ? never : often, seconds, seconds);
  return fact && lasting(fact.says, lasts);
}
