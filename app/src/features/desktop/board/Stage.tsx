// The board on show, with its front edge and what is drawn on it. What is said of it is on the pill, on the scoresheet and
// in the talk. A step draws this again and little else, so each part takes only what it needs.
import { useEffect, useState, useSyncExternalStore } from 'react';

import { useAppearance } from '../appearance';
import { draw, pause, playOnBoard } from '../drive/actions';
import { missKey, useAiGame, useFailed, useGone, useMiss, useReview } from '../drive/data';
import { useEvaluation } from '../drive/useEvaluation';
import { SMALL, type Plan } from '../geometry';
import { shownFen, shownMove } from '../store/line';
import { other, type Board } from '../store/model';
import { canMove } from '../store/moves';
import { usePick } from '../store/pick';
import { isLoading, stripOf } from '../store/status';
import { missOf } from '../store/subjects';
import { boardOnShow } from '../store/threads';
import { isToCome } from '../store/walk';
import { useBoard } from '../store/workspace';
import { Chances } from './Chances';
import { DeskBoard } from './DeskBoard';
import { Edge, Ranks } from './Edge';
import { useGlimpse } from './glimpse';
import { aheadOf, bestOn, courseOn, frameOf, labelOn, refusedOf, solvedOf } from './onShow';
import { overlayOf } from './overlay';
import { usePen } from './pen';
import { ShortOfTime } from './play/Clocks';
import { isSettingUp } from './play/open';
import { SetBoard } from './play/SetBoard';
import { refuse } from './refusal';
import { saidOn } from './said';
import { SideLine } from './SideLine';
import { listenForTouch } from './sound';
import { Turned } from './Turned';

/**
 * `names` is where both sides stand at the board, because the scoresheet does not have them, and `bar` where their chances do.
 * `name` is the board's own, where two lie beside each other.
 */
export function Stage({ size, names, bar, name }: Pick<Plan, 'size' | 'names' | 'bar'> & { readonly name: string | null }) {
  const orientation = useBoard().orientation;
  const settingUp = usePick(isSettingUp);
  useEffect(listenForTouch, []);
  if (settingUp) return <div className="on-stage" data-bar={bar ?? undefined}><Ranks orientation={orientation} /><SetBoard size={size} orientation={orientation} /><Turned /></div>;
  return (
    <div className="on-stage" data-names={names ?? undefined} data-bar={bar ?? undefined}>
      {names ? <SideLine side={other(orientation)} /> : null}
      <Ranks orientation={orientation} />
      <Position size={size} name={name} />
      <Edge orientation={orientation} />
      {names ? <SideLine side={orientation} /> : null}
      {bar ? <Chances near={orientation} across={bar === 'front'} small={size < SMALL} /> : null}
      <Heard />
      <Turned />
    </div>
  );
}

/** The best moves as one word: they are seldom another move, however often Stockfish speaks. */
function useBest(board: Board): string {
  const library = usePick((space) => space.library);
  const { arrows, engine } = useAppearance();
  return useEvaluation(({ lines }) => (engine && arrows ? bestOn(board, library, lines).join(' ') : ''));
}

/** So long the arrow of what punishes a try waits for the server, whose words say why. */
const ANSWER_MS = 4000;

/** What the server says of the last wrong try, and whether it is worth waiting for. */
function useAnswer(board: Board) {
  const { data, loading } = useMiss(board);
  const last = missOf(board);
  const awaited = last && !data && loading ? missKey(last) : null;
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    if (awaited === null) return undefined;
    const timer = setTimeout(() => setLate(awaited), ANSWER_MS);
    return () => clearTimeout(timer);
  }, [awaited]);
  return { miss: data, missComes: awaited !== null && awaited !== late };
}

/** The board itself, with what is drawn on it. */
function Position({ size, name }: { readonly size: number; readonly name: string | null }) {
  const board = useBoard();
  const { data: review } = useReview(board);
  const { data: ai } = useAiGame(board);
  // What it is about is no longer there, so a move would be an answer to nobody.
  const gone = useGone(board);
  const best = useBest(board);
  const pen = usePen();
  const fen = shownFen(board);
  const answer = useAnswer(board);
  const over = overlayOf(board, { fen, review, label: labelOn(board, ai), ...answer, engine: best ? best.split(' ') : [] });
  const ahead = aheadOf(board, ai);
  const meant = usePick((space) => boardOnShow(space).id) === board.id;
  const glimpse = useGlimpse();
  // The board of the store waits under it. No hand comes to this one: a press anywhere ends it first.
  const passing = meant && glimpse && { fen: glimpse.fen, lastMove: glimpse.last, interactive: false, ahead: null, grade: null, arrows: [], squares: [], glimpse: true };
  return (
    <DeskBoard
      // Each board has its own selection and marks, and one does not glide into another.
      key={board.id}
      name={name}
      fen={isLoading(board) && !isToCome(board) ? null : fen}
      orientation={board.orientation}
      size={size}
      lastMove={shownMove(board)}
      course={courseOn(board)}
      solved={solvedOf(board)}
      interactive={!gone && ahead === null && canMove(board)}
      // A move that was lined up is made when its turn comes, and the player can be at the board beside this one by then.
      onMove={(uci) => playOnBoard(uci, board.id)}
      ahead={ahead}
      frame={gone ? null : frameOf(board, meant)}
      grade={over.grade}
      arrows={over.arrows}
      squares={over.squares}
      refused={refusedOf(board)}
      onRefuse={(says) => refuse(fen, says)}
      drawing={board.drawn}
      onDraw={draw}
      pen={pen}
      // A hand on the board stops what plays by itself, and the pieces are the player's. A game between others goes on.
      onTouch={() => {
        if (board.show?.playing || board.runs || (board.subject.kind === 'walk' && board.subject.going)) pause();
      }}
      {...passing}
    />
  );
}

/** Words that are read out again although they are the same. */
const again = (words: string, count: number) => (words && count % 2 === 1 ? `${words}\u00a0` : words);

/**
 * The scoresheet and the graph say where they are when the keyboard goes along them, so it is not said twice. On a page the
 * board follows what somebody goes along there, and that has said itself what it is.
 */
const isReading = () => document.activeElement?.closest('[data-moves], .leaf') != null;
const onFocus = (tell: () => void) => {
  document.addEventListener('focusin', tell);
  document.addEventListener('focusout', tell);
  return () => {
    document.removeEventListener('focusin', tell);
    document.removeEventListener('focusout', tell);
  };
};

/** The board for who does not see it: what has happened on it and what it asks. */
export function Heard() {
  const board = useBoard();
  const review = useReview(board).data;
  const ai = useAiGame(board).data;
  const graded = board.subject.kind === 'game' || board.subject.kind === 'ai' ? overlayOf(board, { fen: shownFen(board), review, label: labelOn(board, ai), engine: [] }).grade : null;
  const said = saidOn(board, stripOf(board, { review, ai, gone: useGone(board), failed: useFailed(board) }), graded);
  const reading = useSyncExternalStore(onFocus, isReading, () => false);
  return (
    <>
      <span className="sr-only" aria-live={reading ? 'off' : 'polite'}>
        {/* Each of the two is of its own, so that only what is new is read out. The same words about another move, or about
            another wrong one, are said again. */}
        <span>{isLoading(board) ? '' : again(said.news, board.line.cursor)}</span> <span>{isLoading(board) ? '' : again(said.asks, refusedOf(board))}</span>
      </span>
      <ShortOfTime board={board} />
    </>
  );
}
