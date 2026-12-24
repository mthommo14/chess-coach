// The board, in plain DOM: every piece is one element that CSS moves, so a move is one style change and nothing else on
// the page is touched. The rules of a hand on it are in hand.ts, the tracking of pieces is the shared one.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

import type { BoardArrow, Color } from '@/api/types';
import { cellToSquare, isLightSquare, pointToSquare, squareToCell } from '@/features/board/geometry';
import { checkSquare, diffPieces, isPromotionMove, legalDestinations, type BoardPiece } from '@/features/board/pieces';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { plural } from '../format';
import { reducedMotion } from '../motion';
import type { Grade } from '../reviewModel';
import { colorName, turnOf } from '../store/model';
import { Arrows, Coordinates, SquareGrid, Strokes } from './BoardParts';
import { GradeMark } from './GradeMark';
import { addStroke, aheadDestinations, aheadNow, aimedAt, isNext, lonePiece, ownSquares, toneOf, type Ahead, type Destinations, type Drawing, type Stroke } from './hand';
import { PieceImage, pieceName } from './pieces';
import { whyNot } from './play/refused';
import { Promotion } from './Promotion';
import { piecesOf } from './said';
import { playSound, soundOf } from './sound';

import '../styles/stage.css';

/** How far a press may wander and still be a press. A finger is less steady than a mouse. */
const SLACK = { mouse: 3, touch: 8 } as const;

export interface DeskBoardProps {
  /** Null while it is being fetched: the empty board keeps its size, and shows no position that is not so. */
  readonly fen: string | null;
  readonly orientation: Color;
  readonly size: number;
  readonly lastMove?: { readonly from: string; readonly to: string } | null;
  /** The pieces of the side to move can be moved. */
  readonly interactive: boolean;
  /** The square of a piece that is in the hand when the board appears, to show somebody new what a press does. */
  readonly start?: string;
  readonly onMove: (uci: string) => void;
  /** The player's colour while the other side is thinking: a move of theirs can be lined up. */
  readonly ahead?: Color | null;
  /** Who has the pieces beside the player: four corners for both, a whole frame for the coach. */
  readonly frame?: 'both' | 'coach' | null;
  /** How good the last move was: a badge on its square. */
  readonly grade?: Grade | null;
  readonly arrows?: readonly BoardArrow[];
  /** The squares the coach points at. */
  readonly squares?: readonly string[];
  readonly drawing?: Drawing | null;
  readonly onDraw?: (drawing: Drawing) => void;
  /** One finger draws and does not move, for a screen without a right button. */
  readonly pen?: boolean;
  /** Something was pressed on the board. */
  readonly onTouch?: () => void;
  /** Grows with every move that was not the answer: the piece goes back to where it was. */
  readonly refused?: number;
  /** Why a piece does not go where it was put, in one line. */
  readonly onRefuse?: (says: string) => void;
}

/** The pieces on the board and how they got there from the position before. */
interface Track {
  readonly fen: string | null;
  readonly from: string | null;
  readonly orientation: Color;
  readonly size: number;
  readonly pieces: readonly BoardPiece[];
  readonly taken: readonly BoardPiece[];
  readonly moved: ReadonlySet<string>;
  /** Whether the change is one the eye can follow; anything bigger is shown at once. */
  readonly glide: boolean;
}

const byId = (a: BoardPiece, b: BoardPiece) => (a.id < b.id ? -1 : 1);
const NO_SQUARES: ReadonlySet<string> = new Set();
const NO_MOVES: Destinations = new Map();

function follow(before: Track | null, fen: string | null, orientation: Color, size: number): Track {
  if (before && before.fen === fen) return { ...before, orientation, size, taken: [], moved: NO_SQUARES, glide: false };
  if (fen === null) return { fen, from: null, orientation, size, pieces: [], taken: [], moved: NO_SQUARES, glide: false };
  const pieces = diffPieces(before?.pieces ?? [], fen);
  const squares = new Map(before?.pieces.map((piece) => [piece.id, piece.square]));
  const ids = new Set(pieces.map((piece) => piece.id));
  const moved = new Set(pieces.filter((piece) => squares.has(piece.id) && squares.get(piece.id) !== piece.square).map((piece) => piece.id));
  const taken = before ? before.pieces.filter((piece) => !ids.has(piece.id)) : [];
  const glide = squares.size > 0 && moved.size > 0 && moved.size <= 2 && taken.length <= 1 && before!.orientation === orientation && before!.size === size;
  // Sorted by id: a node that keeps its place in the page keeps its transition.
  return { fen, from: before?.fen ?? null, orientation, size, pieces: pieces.sort(byId), taken: glide ? taken : [], moved, glide };
}

/** What the pointer is doing, from its press to its release. */
interface Held {
  readonly pointer: number;
  readonly finger: boolean;
  readonly square: string;
  readonly x: number;
  readonly y: number;
  /** The board's place on the screen, read once: it cannot move under a hand. */
  readonly left: number;
  readonly top: number;
  /** The piece was in the hand already, so a press puts it down. */
  readonly again: boolean;
  readonly drawing: boolean;
  dragging: boolean;
}

interface Picked {
  readonly fen: string;
  readonly square: string;
  /** Picked up while the other side was thinking, so it stays in the hand when their move comes. */
  readonly ahead: boolean;
}

export function DeskBoard(props: DeskBoardProps) {
  const { fen, orientation, size, interactive, onMove, lastMove: last = null } = props;
  const cell = size / 8;

  const [track, setTrack] = useState(() => follow(null, fen, orientation, size));
  // Each of these belongs to one position.
  const [picked, setPicked] = useState<Picked | null>(fen && props.start ? { fen, square: props.start, ahead: false } : null);
  const [promotion, setPromotion] = useState<{ readonly fen: string; readonly from: string; readonly to: string } | null>(null);
  const [dropped, setDropped] = useState<{ readonly fen: string; readonly to: string } | null>(null);
  const [lined, setLined] = useState<Ahead | null>(null);
  const [due, setDue] = useState<{ readonly fen: string; readonly uci: string } | null>(null);
  const [drag, setDrag] = useState<{ readonly square: string; readonly code: PieceCode; readonly finger: boolean } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [live, setLive] = useState<Stroke | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  /** For who does not see the board. The same words are said again when they are so again. */
  const say = (words: string) => setStatus((now) => (now === words ? `${words}\u00a0` : words));

  let shown = track;
  if (track.fen !== fen || track.orientation !== orientation || track.size !== size) {
    shown = follow(track, fen, orientation, size);
    setTrack(shown);
    if (track.fen !== fen) {
      // What was in the hand is not in it again when the same position comes back.
      if (picked && !(picked.ahead && fen && isNext(picked.fen, fen))) setPicked(null);
      if (promotion) setPromotion(null);
      if (status) setStatus('');
      if (dropped && dropped.fen !== track.fen) setDropped(null);
    }
  }

  const next = lined && fen ? aheadNow(lined, fen) : 'wait';
  if (fen && next !== 'wait') {
    setLined(null);
    if (next !== 'drop') setDue({ fen, uci: next.uci });
  }

  const turn = fen ? turnOf(fen) : 'white';
  const early = fen !== null && !interactive && props.ahead && props.ahead !== turn ? props.ahead : null;
  const mover = interactive ? turn : early;
  const own = fen && mover ? ownSquares(fen, mover) : NO_SQUARES;
  const reach: Destinations = !fen || !mover ? NO_MOVES : early ? aheadDestinations(fen, early) : legalDestinations(fen);
  const inHand = picked && fen && own.has(picked.square) && (picked.fen === fen || (picked.ahead && isNext(picked.fen, fen))) ? picked.square : null;
  const targets = inHand ? (reach.get(inHand) ?? []) : [];
  const promoting = promotion?.fen === fen ? promotion : null;
  const waiting = early && lined?.fen === fen ? lined : null;
  const strokes = props.drawing && props.drawing.fen === fen ? props.drawing.strokes : [];
  const check = fen ? checkSquare(fen) : null;
  const at = new Map(shown.pieces.map((piece) => [piece.square, piece.code]));

  const root = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  /** The piece that nobody has picked up themselves yet: the first press on it does not put it down. */
  const offered = useRef(props.start);
  const pointer = useRef({ x: 0, y: 0 });
  const tried = useRef<{ readonly from: string; readonly to: string } | null>(null);

  const place = (square: string) => {
    const { col, row } = squareToCell(square, orientation);
    return `translate(${col * cell}px, ${row * cell}px)`;
  };
  const aim = (from: string, to: string | null): string | null => {
    if (!fen || !to || from === to) return null;
    if (early) return reach.get(from)?.includes(to) ? to : null;
    return aimedAt(fen, reach, from, to);
  };

  /** Brings a piece back to its square from somewhere else, after a move that did not happen. */
  const bringBack = (square: string, from: string, wait: number) => {
    const node = root.current?.querySelector<HTMLElement>(`[data-on="${square}"]`);
    if (!node || reducedMotion()) return;
    node.animate(
      [
        { transform: from, zIndex: 3, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        { transform: place(square), zIndex: 3 },
      ],
      { duration: 180, delay: wait, fill: 'backwards' },
    );
  };

  const play = (from: string, to: string, byHand: boolean) => {
    if (!fen) return;
    if (early) {
      setLined({ fen, from, to });
      setPicked(null);
      say(`${pieceName(at.get(from)!)} to ${to} next, if it can`);
      return;
    }
    if (byHand) setDropped({ fen, to });
    if (isPromotionMove(fen, from, to)) {
      setPromotion({ fen, from, to });
      return;
    }
    setPicked(null);
    tried.current = { from, to };
    onMove(from + to);
  };

  /** Says why a piece did not go there, and shows the king that is in check. */
  const refuse = (from: string, to: string) => {
    if (!fen) return;
    const says = early ? 'That piece cannot go there.' : whyNot(fen, from, to);
    say(says);
    props.onRefuse?.(says);
    if (check) root.current?.querySelector('.check')?.animate([{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }], { duration: 260, iterations: 2 });
  };

  /** Enter on a square: pick a piece up, say where it goes, or put it down. False when there is nothing of that to do. */
  const activate = (square: string): boolean => {
    if (!mover || !fen) return false;
    const to = inHand && aim(inHand, square);
    if (inHand && to) play(inHand, to, false);
    else if (own.has(square) && (square !== inHand || offered.current === square)) {
      offered.current = undefined;
      setPicked({ fen, square, ahead: early !== null });
      say(`${pieceName(at.get(square)!)} on ${square}, ${plural(reach.get(square)?.length ?? 0, 'move')}`);
    } else if (inHand) {
      setPicked(null);
      if (square === inHand) say(`${pieceName(at.get(square)!)} put down`);
      else refuse(inHand, square);
    } else {
      // The piece that has just moved is where the hand still is: whoever presses again wants to go on.
      if (at.has(square) && square !== last?.to && reach.size > 0) say(`${colorName(mover)} to move`);
      return false;
    }
    return true;
  };

  // ---------- pointer ----------

  const moveGhost = () => {
    const hand = held.current;
    if (hand && ghost.current) ghost.current.style.transform = `translate(${pointer.current.x - hand.left - cell / 2}px, ${pointer.current.y - hand.top - cell / 2}px)`;
  };
  // The piece must be under the pointer on the very frame it is lifted.
  useLayoutEffect(() => {
    if (drag) moveGhost();
  });

  const letGo = () => {
    held.current = null;
    setDrag(null);
    setOver(null);
    setLive(null);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // A second finger, while the first has something in hand.
    if (promoting || held.current || !fen) return;
    const { left, top } = root.current!.getBoundingClientRect();
    const { clientX: x, clientY: y, pointerId, pointerType } = event;
    const square = pointToSquare(x - left, y - top, size, orientation);
    if (!square) return;
    const right = event.button === 2 || (event.button === 0 && event.ctrlKey);
    if (event.button !== 0 && !right) return;
    pointer.current = { x, y };
    setLined(null);
    const drawing = right || props.pen === true;
    const hand: Held = { pointer: pointerId, finger: pointerType === 'touch', square, x, y, left, top, again: inHand === square && offered.current !== square, drawing, dragging: false };
    offered.current = undefined;
    if (drawing) {
      if (!props.onDraw) return;
      held.current = hand;
      root.current!.setPointerCapture(pointerId);
      setLive({ from: square, to: square, tone: toneOf(event) });
      return;
    }
    if (strokes.length > 0) props.onDraw?.({ fen, strokes: [] });
    props.onTouch?.();
    setFocus(square);
    if (!mover) return;
    const to = inHand && aim(inHand, square);
    if (inHand && to) {
      play(inHand, to, false);
      return;
    }
    if (!own.has(square)) {
      setPicked(null);
      if (inHand) refuse(inHand, square);
      return;
    }
    held.current = hand;
    root.current!.setPointerCapture(pointerId);
    if (inHand !== square) setPicked({ fen, square, ahead: early !== null });
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const hand = held.current;
    if (!hand || hand.pointer !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    pointer.current = { x, y };
    // The other button, pressed as well, takes it all back.
    if (event.buttons === 3) {
      letGo();
      return;
    }
    const square = pointToSquare(x - hand.left, y - hand.top, size, orientation);
    if (hand.drawing) {
      const tone = toneOf(event);
      if (!square) setLive(null);
      else if (live?.to !== square || live.tone !== tone) setLive({ from: hand.square, to: square, tone });
      return;
    }
    if (!hand.dragging) {
      if (Math.hypot(x - hand.x, y - hand.y) < SLACK[hand.finger ? 'touch' : 'mouse']) return;
      const code = at.get(hand.square);
      if (!code || !own.has(hand.square)) return;
      hand.dragging = true;
      setDrag({ square: hand.square, code, finger: hand.finger });
    }
    moveGhost();
    const to = aim(hand.square, square);
    if (to !== over) setOver(to);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const hand = held.current;
    if (!hand || hand.pointer !== event.pointerId) return;
    const square = pointToSquare(event.clientX - hand.left, event.clientY - hand.top, size, orientation);
    const lifted = ghost.current?.style.transform;
    letGo();
    if (hand.drawing) {
      if (square && fen) props.onDraw?.({ fen, strokes: addStroke(strokes, { from: hand.square, to: square, tone: toneOf(event) }) });
      return;
    }
    if (!hand.dragging) {
      if (hand.again) setPicked(null);
      return;
    }
    const to = own.has(hand.square) ? aim(hand.square, square) : null;
    if (to) {
      play(hand.square, to, true);
      return;
    }
    if (lifted) bringBack(hand.square, lifted, 0);
    if (square && square !== hand.square) refuse(hand.square, square);
  };

  // ---------- keyboard ----------

  const focusSquare = (square: string) => {
    setFocus(square);
    root.current?.querySelector<HTMLElement>(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && (held.current || inHand || waiting)) {
      letGo();
      setPicked(null);
      setLined(null);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const square = (event.target as HTMLElement).dataset.square;
    if (!square || event.ctrlKey || event.metaKey || event.altKey) return;
    const { col, row } = squareToCell(square, orientation);
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (step) {
      const next = cellToSquare(col + step[0]!, row + step[1]!, orientation);
      if (next) focusSquare(next);
    } else if (event.key === 'p' || event.key === 'P') {
      if (fen) say(piecesOf(fen));
      // A key that has nothing to do on the board is one for the page: it goes on to the next puzzle.
    } else if ((event.key !== 'Enter' && event.key !== ' ') || !activate(square)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  // ---------- what follows from a new position ----------

  // A move that was lined up is played on the very position it was waiting for.
  const answered = useRef(due);
  useEffect(() => {
    if (!due || due === answered.current || due.fen !== fen || !interactive) return;
    answered.current = due;
    tried.current = { from: due.uci.slice(0, 2), to: due.uci.slice(2, 4) };
    onMove(due.uci);
  }, [due, fen, interactive, onMove]);

  useEffect(() => {
    if (shown.fen && shown.glide) playSound(soundOf(shown.fen, shown.taken.length > 0));
  }, [shown]);

  const refusals = useRef(props.refused ?? 0);
  useLayoutEffect(() => {
    const count = props.refused ?? 0;
    if (count === refusals.current) return;
    if (count > refusals.current && tried.current) bringBack(tried.current.from, place(tried.current.to), 140);
    refusals.current = count;
    // Asking for the answer counts like a wrong move, and then no piece comes back.
    tried.current = null;
  });

  // A piece put down by hand is already where it goes, and what it took is gone with it.
  const byHand = dropped !== null && dropped.fen === shown.from && shown.pieces.some((piece) => piece.square === dropped.to && shown.moved.has(piece.id));
  const stop = focus ?? inHand ?? (fen && mover ? lonePiece(fen, mover) : null) ?? cellToSquare(0, 7, orientation)!;
  const shade = (square: string) => (isLightSquare(square) ? 'on-l' : 'on-d');
  const tile = (square: string, name: string, key = name) => <i key={`${key}${square}`} className={`sq ${name} ${shade(square)}`} style={{ transform: place(square) }} />;

  return (
    <div className={`board-wrap${props.frame ? ` ${props.frame}` : ''}`} style={{ width: size, height: size, ['--cell' as string]: `${cell}px` }}>
      {props.frame === 'both' ? ['a', 'b', 'c', 'd'].map((corner) => <span key={corner} className={`corner ${corner}`} />) : null}
      <div
        ref={root}
        className={`desk${shown.glide ? '' : ' still'}${drag ? ' dragging' : ''}${props.pen ? ' pen' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={letGo}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={onKeyDown}
        data-testid="desk-board"
        data-fen={fen ?? ''}
        aria-busy={fen === null || undefined}
      >
        <div className="under" aria-hidden>
          {last ? [last.from, last.to].map((square) => tile(square, 'last')) : null}
          {waiting ? [waiting.from, waiting.to].map((square) => tile(square, 'lined')) : null}
          {inHand ? tile(inHand, 'held') : null}
          {check ? tile(check, 'check') : null}
          {(props.squares ?? []).map((square) => tile(square, 'point'))}
          <Coordinates orientation={orientation} held={inHand} />
        </div>

        <div aria-hidden>
          {(byHand ? [] : shown.taken).map((piece) => (
            <div key={`x${piece.id}-${fen}`} className="pc taken" style={{ transform: place(piece.square) }}>
              <PieceImage code={piece.code} />
            </div>
          ))}
          {shown.pieces.map(({ id, code, square }) => {
            const name = [
              'pc',
              own.has(square) && 'mine',
              shown.moved.has(id) && 'moved',
              ((byHand && dropped?.to === square) || (promoting?.from === square && dropped?.fen === fen)) && 'put',
              drag?.square === square && 'lifted',
            ];
            return (
              // While it is asked what a pawn becomes, the pawn stands on the last square.
              <div key={id} className={name.filter(Boolean).join(' ')} data-on={square} style={{ transform: place(promoting?.from === square ? promoting.to : square) }}>
                <PieceImage code={code} />
              </div>
            );
          })}
        </div>

        <div aria-hidden>
          {targets.map((square) => tile(square, `${at.has(square) ? 'take' : 'dot'}${square === over ? ' on' : ''}`, 'to'))}
          {over && !targets.includes(over) ? tile(over, 'dot on', 'to') : null}
        </div>

        <Arrows arrows={props.arrows ?? []} orientation={orientation} />
        <Strokes strokes={strokes} live={live} orientation={orientation} />
        <SquareGrid
          about="P says where the pieces are"
          orientation={orientation}
          label={fen ? `Chessboard, ${turn} to move` : 'Chessboard, still empty'}
          readOnly={!mover}
          pieces={at}
          selected={inHand}
          targets={targets}
          check={check}
          stop={stop}
        />
      </div>

      {props.grade && last ? (
        <i key={`${fen}${props.grade}`} className="sq at-badge" style={{ transform: place(last.to) }}>
          <GradeMark grade={props.grade} />
        </i>
      ) : null}
      {drag ? (
        <div ref={ghost} className={`ghost${drag.finger ? ' finger' : ''}`} aria-hidden>
          <PieceImage code={drag.code} />
        </div>
      ) : null}
      {promoting ? (
        <Promotion
          square={promoting.to}
          orientation={orientation}
          onChoose={(piece) => {
            setPromotion(null);
            setPicked(null);
            focusSquare(promoting.to);
            tried.current = promoting;
            onMove(promoting.from + promoting.to + piece);
          }}
          onCancel={() => {
            setPromotion(null);
            setDropped(null);
            focusSquare(promoting.from);
          }}
        />
      ) : null}
      <span className="sr-only" role="status">
        {status}
      </span>
    </div>
  );
}
