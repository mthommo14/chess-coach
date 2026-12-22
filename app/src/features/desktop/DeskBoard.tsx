// The desktop board, in plain DOM: pieces are single elements moved by CSS transitions, so a move is one
// style change and nothing else on the page is touched. Chess rules and piece tracking are the shared ones.
import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

import type { BoardArrow, Color } from '@/api/types';
import { cellToSquare, FILES, isLightSquare, pointToSquare, squareToCell } from '@/features/board/geometry';
import { checkSquare, diffPieces, isPromotionMove, legalDestinations, type BoardPiece } from '@/features/board/pieces';
import { PIECE_SVGS, type PieceCode } from '@/features/board/pieceSvgs';

import { useAppearance, type PieceSet } from './appearance';
import { ARROW_WIDTH, arrowShape } from './arrows';
import { FLAT_SVGS } from './flatPieces';
import { GradeMark } from './GradeMark';
import { plural } from './format';
import { boardTint } from './palette';
import type { Grade } from './reviewModel';

const DRAG_AFTER_PX = 5;
const PROMOTIONS = ['q', 'n', 'r', 'b'] as const;
const PROMOTION_NAMES = { q: 'queen', n: 'knight', r: 'rook', b: 'bishop' } as const;
const PIECE_NAMES: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
const TONES = { good: 'var(--arrow-good)', bad: 'var(--arrow-bad)', neutral: 'var(--arrow)' } as const;

export const PIECE_SETS: Readonly<Record<PieceSet, Readonly<Record<PieceCode, string>>>> = { flat: FLAT_SVGS, classic: PIECE_SVGS };

export const pieceName = (code: PieceCode) => `${code[0] === 'w' ? 'white' : 'black'} ${PIECE_NAMES[code[1]!]}`;

/** Every piece drawn once; boards refer to these with `<use>`. Rendered one time by the shell. */
export const PieceSprite = memo(function PieceSprite({ set }: { readonly set: PieceSet }) {
  const symbols = Object.entries(PIECE_SETS[set])
    .map(([code, svg]) => {
      const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
      return `<symbol id="cc-${code}" viewBox="${/viewBox="([^"]+)"/.exec(svg)![1]}">${inner}</symbol>`;
    })
    .join('');
  return <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden dangerouslySetInnerHTML={{ __html: symbols }} />;
});

/** A piece on its own. Without a size the stylesheet gives it one. */
export function PieceImage({ code, size }: { readonly code: PieceCode; readonly size?: number }) {
  return (
    <svg className="piece-art" width={size} height={size} aria-hidden>
      <use href={`#cc-${code}`} />
    </svg>
  );
}

export interface DeskBoardProps {
  readonly fen: string;
  readonly orientation: Color;
  readonly size: number;
  readonly lastMove: { readonly from: string; readonly to: string } | null;
  readonly interactive: boolean;
  readonly onMove?: (uci: string) => void;
  /** A move shown to try out only: pieces select, and nothing is played. */
  readonly onTry?: () => void;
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
  const look = useAppearance();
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
  const turn = fen.split(' ')[1] === 'b' ? 'black' : 'white';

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
    if (props.onTry) props.onTry();
    else props.onMove?.(from + to);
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

  // The choice of a piece can be left with Escape however it was opened.
  const choosing = promoting !== null;
  useEffect(() => {
    if (!choosing) return undefined;
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setPromotion(null);
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, [choosing]);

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
  const last = look.highlights ? props.lastMove : null;
  const focusable = focus ?? cellToSquare(0, 7, orientation)!;
  const arrows = [...(props.arrows ?? []), ...mine.arrows];
  const glyph = Math.round(cell * 0.92);
  const inset = (cell - glyph) / 2;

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
        {last ? (
          <div style={props.grade ? { ['--grade' as string]: boardTint(props.grade) } : undefined}>
            <i className="sq-last sq-from" style={{ transform: place(last.from) }} />
            <i className="sq-last sq-to" style={{ transform: place(last.to) }} />
          </div>
        ) : null}
        {(props.highlights ?? []).map((square) => (
          <i key={square} className="sq-mark" style={{ transform: place(square) }} />
        ))}
        {mine.squares.map((square) => (
          <i key={square} className="sq-mine" style={{ transform: place(square) }} />
        ))}
        {selected ? <i className="sq-selected" style={{ transform: place(selected) }} /> : null}
        {check ? <i key={fen} className="sq-check" style={{ transform: place(check) }} /> : null}
        {look.coordinates ? <Coordinates orientation={orientation} tinted={[last?.from, last?.to, selected]} /> : null}
      </div>

      <div className="board-pieces" aria-hidden>
        {(byHand ? [] : shown.taken).map((piece) => (
          <div key={`x${piece.id}-${fen}`} className="piece piece-taken" style={{ transform: place(piece.square), padding: inset }}>
            <PieceImage code={piece.code} size={glyph} />
          </div>
        ))}
        {shown.pieces.map((piece) => {
          const still = byHand && dropped?.to === piece.square;
          const movable = legal.has(piece.square);
          return (
            <div
              key={piece.id}
              className={`piece${movable ? ' piece-mine' : ''}${shown.moved.has(piece.id) ? ' piece-moved' : ''}${still ? ' piece-dropped' : ''}${drag?.square === piece.square ? ' piece-lifted' : ''}`}
              style={{ transform: place(piece.square), padding: inset }}
            >
              <PieceImage code={piece.code} size={glyph} />
            </div>
          );
        })}
      </div>

      <div className="board-marks" aria-hidden>
        {props.hintSquare ? <i className="sq-hint" style={{ transform: place(props.hintSquare) }} /> : null}
        {look.dots
          ? targets.map((square) => (
              <i key={square} className={at.has(square) ? 'sq-capture' : 'sq-dot'} style={{ transform: place(square) }} />
            ))
          : null}
        {props.grade && props.lastMove ? (
          <i key={`${fen}${props.grade}`} className="sq-badge" style={{ transform: place(props.lastMove.to) }} data-corner={corner(props.lastMove.to, orientation)}>
            <GradeMark grade={props.grade} />
          </i>
        ) : null}
        {over ? <i className="sq-over" style={{ transform: place(over) }} /> : null}
      </div>

      {arrows.length > 0 ? (
        <svg className="board-arrows" viewBox="0 0 8 8" aria-hidden>
          {arrows.map((arrow) => {
            const shape = arrowShape(arrow.from, arrow.to, orientation);
            if (!shape) return null;
            const colour = TONES[arrow.tone];
            return (
              <g key={`${arrow.from}${arrow.to}${arrow.tone}`}>
                <g stroke="#fff" fill="none" strokeLinejoin="round" strokeLinecap="round">
                  <path d={shape.shaft} strokeWidth={ARROW_WIDTH + 2 / cell} />
                  <path d={shape.head} strokeWidth={2 / cell} />
                </g>
                <path d={shape.shaft} stroke={colour} strokeWidth={ARROW_WIDTH} fill="none" strokeLinejoin="round" strokeLinecap="round" />
                <path d={shape.head} fill={colour} />
              </g>
            );
          })}
        </svg>
      ) : null}

      <div className="board-grid" role="grid" aria-label={`Chessboard, ${turn} to move`} aria-readonly={!interactive}>
        {Array.from({ length: 8 }, (_, row) => (
          <div key={row} role="row" className="board-row">
            {Array.from({ length: 8 }, (_unused, col) => {
              const square = cellToSquare(col, row, orientation)!;
              const code = at.get(square);
              const name = [
                square,
                code ? pieceName(code) : 'empty',
                square === selected ? 'selected' : null,
                targets.includes(square) ? 'legal move' : null,
                square === check ? 'in check' : null,
              ].filter(Boolean);
              return (
                <div
                  key={square}
                  role="gridcell"
                  data-square={square}
                  tabIndex={square === focusable ? 0 : -1}
                  aria-label={name.join(', ')}
                  aria-selected={square === selected}
                />
              );
            })}
          </div>
        ))}
      </div>

      {drag ? (
        <div ref={ghost} className="piece-ghost" aria-hidden style={{ padding: inset }}>
          <div>
            <PieceImage code={drag.code} size={glyph} />
          </div>
        </div>
      ) : null}

      {promoting ? (
        <Promotion
          color={turn === 'white' ? 'w' : 'b'}
          size={Math.floor(Math.min(1.25 * cell, (size - 48) / 4))}
          onChoose={(piece) => {
            setPromotion(null);
            setSelection(null);
            focusSquare(promoting.to);
            if (props.onTry) props.onTry();
            else props.onMove?.(promoting.from + promoting.to + piece);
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

export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Right click marks a square, right drag draws an arrow, and doing it again takes it away. */
function toggleMark(marks: Marks, from: string, to: string): Marks {
  if (from === to) {
    const on = marks.squares.includes(from);
    return { ...marks, squares: on ? marks.squares.filter((square) => square !== from) : [...marks.squares, from] };
  }
  const same = (arrow: BoardArrow) => arrow.from === from && arrow.to === to;
  return { ...marks, arrows: marks.arrows.some(same) ? marks.arrows.filter((arrow) => !same(arrow)) : [...marks.arrows, { from, to, tone: 'neutral' }] };
}

function Coordinates({ orientation, tinted }: { readonly orientation: Color; readonly tinted: readonly (string | null | undefined)[] }) {
  // On a tinted square the letter stands on a patch of the light squares' colour.
  const look = (square: string) => (tinted.includes(square) ? 'on-light on-tint' : isLightSquare(square) ? 'on-light' : 'on-dark');
  return (
    <>
      {Array.from({ length: 8 }, (_, index) => {
        const rankSquare = cellToSquare(0, index, orientation)!;
        const fileSquare = cellToSquare(index, 7, orientation)!;
        return (
          <span key={index}>
            <b className={`coord ${look(rankSquare)}`} style={{ top: `calc(${index} * var(--cell) + 2px)`, left: 3 }}>
              {rankSquare[1]}
            </b>
            <b className={`coord ${look(fileSquare)}`} style={{ bottom: 2, right: `calc(${7 - index} * var(--cell) + 3px)` }}>
              {FILES[fileSquare.charCodeAt(0) - 97]}
            </b>
          </span>
        );
      })}
    </>
  );
}

function Promotion(props: {
  readonly color: 'w' | 'b';
  readonly size: number;
  readonly onChoose: (piece: (typeof PROMOTIONS)[number]) => void;
  readonly onCancel: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    card.current?.querySelector('button')?.focus();
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      props.onCancel();
      return;
    }
    const buttons = [...card.current!.querySelectorAll('button')];
    const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowRight' || (event.key === 'Tab' && !event.shiftKey) ? 1 : event.key === 'ArrowLeft' || event.key === 'Tab' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    buttons[(now + step + buttons.length) % buttons.length]?.focus();
  };
  return (
    <div className="promotion" onPointerDown={(event) => event.stopPropagation()} onClick={props.onCancel} onKeyDown={onKeyDown}>
      <div ref={card} role="dialog" aria-modal aria-label="Promote the pawn" onClick={(event) => event.stopPropagation()}>
        {PROMOTIONS.map((piece) => (
          <button key={piece} type="button" aria-label={`Promote to ${PROMOTION_NAMES[piece]}`} onClick={() => props.onChoose(piece)} style={{ width: props.size, height: props.size }}>
            <PieceImage code={`${props.color}${piece.toUpperCase()}` as PieceCode} size={Math.round(props.size * 0.9)} />
          </button>
        ))}
      </div>
    </div>
  );
}
