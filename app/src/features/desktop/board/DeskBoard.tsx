// The board, in plain DOM: pieces are single elements moved by CSS transitions, so a move is one style change and
// nothing else on the page is touched. Chess rules and piece tracking are the shared ones.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

import type { BoardArrow, Color } from '@/api/types';
import { cellToSquare, isLightSquare, pointToSquare, squareToCell } from '@/features/board/geometry';
import { checkSquare, diffPieces, isPromotionMove, legalDestinations, type BoardPiece } from '@/features/board/pieces';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { plural } from '../format';
import { reducedMotion } from '../motion';
import { moveTint } from '../palette';
import type { Grade } from '../reviewModel';
import { turnOf } from '../store/model';
import { Arrows, Coordinates, SquareGrid } from './BoardParts';
import { GradeMark } from './GradeMark';
import { PieceImage } from './pieces';
import { Promotion } from './Promotion';

const DRAG_AFTER_PX = 5;

export interface DeskBoardProps {
  readonly fen: string;
  readonly orientation: Color;
  readonly size: number;
  readonly lastMove: { readonly from: string; readonly to: string } | null;
  readonly interactive: boolean;
  readonly onMove: (uci: string) => void;
  readonly hintSquare?: string | null;
  /** How good the last move was: its colour goes on both squares and its symbol on the corner of the second. */
  readonly grade?: Grade | null;
  readonly arrows?: readonly BoardArrow[];
  readonly highlights?: readonly string[];
  /** Shakes the board each time this grows. */
  readonly shakeKey?: number;
}

/** The pieces on the board and how they got there from the position before. */
interface Track {
  readonly fen: string;
  readonly from: string | null;
  readonly orientation: Color;
  readonly size: number;
  readonly pieces: readonly BoardPiece[];
  readonly taken: readonly BoardPiece[];
  readonly moved: ReadonlySet<string>;
  /** Whether the change is one the eye can follow; anything bigger is shown at once. */
  readonly glide: boolean;
}

/** Which way the badge leans, so it stays on the board on the last file and the top rank. */
function corner(square: string, orientation: Color): string {
  const { col, row } = squareToCell(square, orientation);
  return `${row === 0 ? 'low' : 'high'}-${col === 7 ? 'in' : 'out'}`;
}

const byId = (a: BoardPiece, b: BoardPiece) => (a.id < b.id ? -1 : 1);

function follow(before: Track | null, fen: string, orientation: Color, size: number): Track {
  if (before && before.fen === fen) return { ...before, orientation, size, taken: [], moved: new Set(), glide: false };
  const pieces = diffPieces(before?.pieces ?? [], fen);
  const squares = new Map(before?.pieces.map((piece) => [piece.id, piece.square]));
  const ids = new Set(pieces.map((piece) => piece.id));
  const moved = new Set(pieces.filter((piece) => squares.has(piece.id) && squares.get(piece.id) !== piece.square).map((piece) => piece.id));
  const taken = before ? before.pieces.filter((piece) => !ids.has(piece.id)) : [];
  const glide = before !== null && moved.size <= 2 && taken.length <= 1 && before.orientation === orientation && before.size === size;
  // Sorted by id: a node that keeps its place in the page keeps its transition.
  return { fen, from: before?.fen ?? null, orientation, size, pieces: pieces.sort(byId), taken: glide ? taken : [], moved, glide };
}

interface Drag {
  readonly square: string;
  readonly code: PieceCode;
}

interface Marks {
  readonly fen: string;
  readonly arrows: readonly BoardArrow[];
  readonly squares: readonly string[];
}

export function DeskBoard(props: DeskBoardProps) {
  const { fen, orientation, size, interactive } = props;
  const cell = size / 8;

  const [track, setTrack] = useState(() => follow(null, fen, orientation, size));
  let shown = track;
  if (track.fen !== fen || track.orientation !== orientation || track.size !== size) {
    shown = follow(track, fen, orientation, size);
    setTrack(shown);
  }

  // Each of these belongs to one position, so it lapses by itself when the position changes.
  const [selection, setSelection] = useState<{ readonly fen: string; readonly square: string } | null>(null);
  const [promotion, setPromotion] = useState<{ readonly fen: string; readonly from: string; readonly to: string } | null>(null);
  const [marks, setMarks] = useState<Marks>({ fen, arrows: [], squares: [] });
  const [dropped, setDropped] = useState<{ readonly fen: string; readonly to: string } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  const legal = interactive ? legalDestinations(fen) : NO_MOVES;
  const selected = interactive && selection?.fen === fen ? selection.square : null;
  const targets = selected ? (legal.get(selected) ?? []) : [];
  const promoting = promotion?.fen === fen ? promotion : null;
  const mine = marks.fen === fen ? marks : { fen, arrows: [], squares: [] };
  const check = checkSquare(fen);
  const at = new Map(shown.pieces.map((piece) => [piece.square, piece.code]));
  const turn = turnOf(fen);

  const root = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const press = useRef<{ square: string; x: number; y: number; again: boolean; dragging: boolean; right: boolean } | null>(null);
  const pointer = useRef({ x: 0, y: 0 });

  const place = (square: string) => {
    const { col, row } = squareToCell(square, orientation);
    return `translate(${col * cell}px, ${row * cell}px)`;
  };

  const play = (from: string, to: string, byDrag: boolean) => {
    if (isPromotionMove(fen, from, to)) {
      setPromotion({ fen, from, to });
      return;
    }
    if (byDrag) setDropped({ fen, to });
    setSelection(null);
    props.onMove(from + to);
  };

  /** A click or Enter on a square: pick a piece, choose where it goes, or let go of it. */
  const activate = (square: string) => {
    if (!interactive) return;
    if (selected && targets.includes(square)) play(selected, square, false);
    else if (legal.has(square) && square !== selected) {
      setSelection({ fen, square });
      setStatus(`${square} selected, ${plural(legal.get(square)!.length, 'move')}`);
    } else {
      setSelection(null);
      if (selected && square !== selected) setStatus('Not a legal move');
    }
  };

  // ---------- pointer ----------

  const moveGhost = () => {
    const box = root.current?.getBoundingClientRect();
    if (box && ghost.current) {
      ghost.current.style.transform = `translate(${pointer.current.x - box.left - cell / 2}px, ${pointer.current.y - box.top - cell / 2}px)`;
    }
  };
  // The ghost must be under the pointer on the very frame it appears.
  useLayoutEffect(() => {
    if (drag) moveGhost();
  });

  const squareAt = (event: { clientX: number; clientY: number }) => {
    const box = root.current!.getBoundingClientRect();
    return pointToSquare(event.clientX - box.left, event.clientY - box.top, size, orientation);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (promoting) return;
    const square = squareAt(event);
    if (!square) return;
    pointer.current = { x: event.clientX, y: event.clientY };
    if (event.button === 2) {
      press.current = { square, x: event.clientX, y: event.clientY, again: false, dragging: false, right: true };
      return;
    }
    if (event.button !== 0) return;
    if (mine.arrows.length > 0 || mine.squares.length > 0) setMarks({ fen, arrows: [], squares: [] });
    setFocus(square);
    if (!interactive) return;
    if (selected && targets.includes(square)) {
      play(selected, square, false);
      return;
    }
    if (!legal.has(square)) {
      setSelection(null);
      return;
    }
    press.current = { square, x: event.clientX, y: event.clientY, again: selected === square, dragging: false, right: false };
    if (selected !== square) setSelection({ fen, square });
    root.current!.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointer.current = { x: event.clientX, y: event.clientY };
    const held = press.current;
    if (!held || held.right) return;
    if (!held.dragging) {
      if (Math.hypot(event.clientX - held.x, event.clientY - held.y) < DRAG_AFTER_PX) return;
      const code = at.get(held.square);
      if (!code) return;
      held.dragging = true;
      setDrag({ square: held.square, code });
    }
    moveGhost();
    const square = squareAt(event);
    setOver(square && (legal.get(held.square) ?? []).includes(square) ? square : null);
  };

  const endDrag = () => {
    press.current = null;
    setDrag(null);
    setOver(null);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = press.current;
    if (!held) return;
    const square = squareAt(event);
    if (held.right) {
      press.current = null;
      if (square) setMarks(toggleMark(mine, held.square, square));
      return;
    }
    if (!held.dragging) {
      press.current = null;
      if (held.again) setSelection(null);
      return;
    }
    if (square && (legal.get(held.square) ?? []).includes(square)) {
      endDrag();
      play(held.square, square, true);
      return;
    }
    if (square && square !== held.square) setStatus('Illegal move');
    // Let go in the wrong place: the piece goes back to where it was.
    const home = place(held.square);
    const node = ghost.current;
    press.current = null;
    setOver(null);
    if (!node || reducedMotion()) endDrag();
    else {
      const back = node.animate([{ transform: node.style.transform }, { transform: home }], { duration: 120, easing: 'ease-out', fill: 'forwards' });
      back.onfinish = endDrag;
      back.oncancel = endDrag;
    }
  };

  // ---------- keyboard ----------

  const focusSquare = (square: string) => {
    setFocus(square);
    root.current?.querySelector<HTMLElement>(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const square = (event.target as HTMLElement).dataset.square;
    if (!square || event.ctrlKey || event.metaKey || event.altKey) return;
    const { col, row } = squareToCell(square, orientation);
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (step) {
      const next = cellToSquare(col + step[0]!, row + step[1]!, orientation);
      if (next) focusSquare(next);
    } else if (event.key === 'Enter' || event.key === ' ') activate(square);
    else if (event.key === 'Escape' && selected) setSelection(null);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  // ---------- a wrong answer ----------

  const shakes = useRef(props.shakeKey ?? 0);
  useEffect(() => {
    const key = props.shakeKey ?? 0;
    if (key > shakes.current && !reducedMotion()) {
      root.current?.animate(
        [{ transform: 'none' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }],
        { duration: 165, easing: 'ease-in-out' },
      );
    }
    shakes.current = key;
  }, [props.shakeKey]);

  // A piece put down by hand is already where it goes, so what it took is gone with it.
  const byHand = dropped !== null && dropped.fen === shown.from && shown.pieces.some((piece) => piece.square === dropped.to && shown.moved.has(piece.id));
  const last = props.lastMove;
  const tint = moveTint(props.grade);
  const tintOf = (square: string) => (isLightSquare(square) ? tint.light : tint.dark);
  const stop = focus ?? cellToSquare(0, 7, orientation)!;

  return (
    <div
      ref={root}
      className={`board${shown.glide ? '' : ' board-still'}${drag ? ' board-dragging' : ''}`}
      style={{ width: size, height: size, ['--cell' as string]: `${cell}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={endDrag}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={onKeyDown}
      data-testid="desk-board"
      data-fen={fen}
    >
      <div className="board-squares" aria-hidden>
        {last ? [last.from, last.to].map((square) => <i key={square} style={{ transform: place(square), background: tintOf(square) }} />) : null}
        {(props.highlights ?? []).map((square) => (
          <i key={square} className="sq-mark" style={{ transform: place(square) }} />
        ))}
        {mine.squares.map((square) => (
          <i key={square} className="sq-mine" style={{ transform: place(square) }} />
        ))}
        {selected ? <i className="sq-selected" style={{ transform: place(selected) }} /> : null}
        {check ? <i key={fen} className="sq-check" style={{ transform: place(check) }} /> : null}
        <Coordinates orientation={orientation} />
      </div>

      <div className="board-pieces" aria-hidden>
        {(byHand ? [] : shown.taken).map((piece) => (
          <div key={`x${piece.id}-${fen}`} className="piece piece-taken" style={{ transform: place(piece.square) }}>
            <PieceImage code={piece.code} />
          </div>
        ))}
        {shown.pieces.map((piece) => {
          const still = byHand && dropped?.to === piece.square;
          const movable = legal.has(piece.square);
          return (
            <div
              key={piece.id}
              className={`piece${movable ? ' piece-mine' : ''}${shown.moved.has(piece.id) ? ' piece-moved' : ''}${still ? ' piece-dropped' : ''}${drag?.square === piece.square ? ' piece-lifted' : ''}`}
              style={{ transform: place(piece.square) }}
            >
              <PieceImage code={piece.code} />
            </div>
          );
        })}
      </div>

      <div className="board-marks" aria-hidden>
        {props.hintSquare ? <i className="sq-hint" style={{ transform: place(props.hintSquare) }} /> : null}
        {targets.map((square) => (
          <i key={square} className={at.has(square) ? 'sq-capture' : 'sq-dot'} style={{ transform: place(square) }} />
        ))}
        {props.grade && props.lastMove ? (
          <i key={`${fen}${props.grade}`} className="sq-badge" style={{ transform: place(props.lastMove.to) }} data-corner={corner(props.lastMove.to, orientation)}>
            <GradeMark grade={props.grade} />
          </i>
        ) : null}
        {over ? <i className="sq-over" style={{ transform: place(over) }} /> : null}
      </div>

      <Arrows arrows={[...(props.arrows ?? []), ...mine.arrows]} orientation={orientation} cell={cell} />
      <SquareGrid
        orientation={orientation}
        label={`Chessboard, ${turn} to move`}
        readOnly={!interactive}
        pieces={at}
        selected={selected}
        targets={targets}
        check={check}
        stop={stop}
      />

      {drag ? (
        <div ref={ghost} className="piece-ghost" aria-hidden>
          <PieceImage code={drag.code} />
        </div>
      ) : null}

      {promoting ? (
        <Promotion
          color={turn === 'white' ? 'w' : 'b'}
          onChoose={(piece) => {
            setPromotion(null);
            setSelection(null);
            focusSquare(promoting.to);
            props.onMove(promoting.from + promoting.to + piece);
          }}
          onCancel={() => {
            setPromotion(null);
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

const NO_MOVES: ReadonlyMap<string, string[]> = new Map();

/** Right click marks a square, right drag draws an arrow, and doing it again takes it away. */
function toggleMark(marks: Marks, from: string, to: string): Marks {
  if (from === to) {
    const on = marks.squares.includes(from);
    return { ...marks, squares: on ? marks.squares.filter((square) => square !== from) : [...marks.squares, from] };
  }
  const same = (arrow: BoardArrow) => arrow.from === from && arrow.to === to;
  return { ...marks, arrows: marks.arrows.some(same) ? marks.arrows.filter((arrow) => !same(arrow)) : [...marks.arrows, { from, to, tone: 'neutral' }] };
}
