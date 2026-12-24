// The board on show, with its front edge and what is drawn on it. What is said of it is on the pill, on the scoresheet and
// in the talk. A step draws this again and little else, so each part takes only what it needs.
import { useEffect, useSyncExternalStore } from 'react';

import type { Color } from '@/api/types';

import { evaluationFor, useAppearance } from '../appearance';
import { draw, pause, playOnBoard } from '../drive/actions';
import { useAiGame, useFailed, useGone, usePlayer, useReview } from '../drive/data';
import { useEvaluation } from '../drive/useEvaluation';
import type { Plan } from '../geometry';
import { shownFen, shownMove } from '../store/line';
import { other, type Board } from '../store/model';
import { canMove } from '../store/moves';
import { usePick } from '../store/pick';
import { conceals, controllerOf, isLoading, isPicture, stripOf } from '../store/status';
import { boardOnShow } from '../store/threads';
import { isToCome } from '../store/walk';
import { useBoard } from '../store/workspace';
import { DeskBoard } from './DeskBoard';
import { Edge, Ranks } from './Edge';
import { useGlimpse } from './glimpse';
import { aheadOf, courseOn, refusedOf, solvedOf } from './onShow';
import { overlayOf } from './overlay';
import { usePen } from './pen';
import { isSettingUp } from './play/open';
import { SetBoard } from './play/SetBoard';
import { refuse } from './refusal';
import { saidOn } from './said';
import { SideLine } from './SideLine';
import { listenForTouch } from './sound';
import { Turned } from './Turned';

/** `names` is where both sides stand at the board, because the scoresheet does not have them. `name` is the board's own, where two lie beside each other. */
export function Stage({ size, names, name }: { readonly size: number; readonly names: Plan['names']; readonly name: string | null }) {
  const orientation = useBoard().orientation;
  const settingUp = usePick(isSettingUp);
  useEffect(listenForTouch, []);
  if (settingUp) return <div className="on-stage"><Ranks orientation={orientation} /><SetBoard size={size} orientation={orientation} /><Turned /></div>;
  return (
    <div className="on-stage" data-names={names ?? undefined}>
      {names ? <SideLine side={other(orientation)} /> : null}
      <Ranks orientation={orientation} />
      <Position size={size} name={name} />
      <Weighed orientation={orientation} />
      {names ? <SideLine side={orientation} /> : null}
      <Heard />
      <Turned />
    </div>
  );
}

/** What Stockfish thinks is kept from the player here. */
const useHidden = (board: Board): boolean => {
  const library = usePick((space) => space.library);
  return conceals(board) || isPicture(board, library);
};

/** Stockfish says something new many times a second, and only this is drawn again with it. */
function Weighed({ orientation }: { readonly orientation: Color }) {
  const board = useBoard();
  const hidden = useHidden(board);
  const level = usePlayer().data?.level.name ?? null;
  const shown = evaluationFor(useAppearance(), level);
  const cp = useEvaluation((evaluation) => evaluation.cp);
  return <Edge cp={hidden ? null : cp} orientation={orientation} hidden={hidden || shown === 'off' || isLoading(board)} numbers={shown === 'numbers'} />;
}

/** The best moves as one word: they are seldom another move, however often Stockfish speaks. */
function useBest(board: Board, wanted: boolean): string {
  const asks = wanted && !board.show && !isLoading(board);
  return useEvaluation(({ lines }) => (asks ? lines.flatMap((line) => line.moves[0]?.uci ?? []).join(' ') : ''));
}

/** The board itself, with what is drawn on it. */
function Position({ size, name }: { readonly size: number; readonly name: string | null }) {
  const board = useBoard();
  const { data: review } = useReview(board);
  const { data: ai } = useAiGame(board);
  // What it is about is no longer there, so a move would be an answer to nobody.
  const gone = useGone(board);
  const hidden = useHidden(board);
  const { arrows } = useAppearance();
  const best = useBest(board, arrows && !hidden);
  const pen = usePen();
  const fen = shownFen(board);
  const who = controllerOf(board);
  const label = ai && !board.show && !board.trial ? (ai.moves[board.line.cursor - 1]?.label ?? null) : null;
  const over = overlayOf(board, { fen, review, label, engine: best ? best.split(' ') : [] });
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
      frame={gone || who === 'you' ? null : who}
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
  const said = saidOn(board, stripOf(board, { review, ai, gone: useGone(board), failed: useFailed(board) }));
  const reading = useSyncExternalStore(onFocus, isReading, () => false);
  return (
    <span className="sr-only" aria-live={reading ? 'off' : 'polite'}>
      {/* Each of the two is of its own, so that only what is new is read out. The same words about another move, or about
          another wrong one, are said again. */}
      <span>{isLoading(board) ? '' : again(said.news, board.line.cursor)}</span> <span>{isLoading(board) ? '' : again(said.asks, refusedOf(board))}</span>
    </span>
  );
}
