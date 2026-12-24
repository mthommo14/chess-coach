// A position that is put together by hand, on a board of its own: pieces from the two trays, pressed or dragged, or put
// down by their letter. The rules of it are in setup.ts. Stockfish has nothing to say here. Mounted while it is open.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

import { cellToSquare, pointToSquare, squareToCell } from '@/features/board/geometry';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { flip, pasteBoard } from '../../drive/actions';
import { Icon } from '../../Icon';
import { closeOver, Over } from '../../shell/Over';
import { useViewport } from '../../shell/viewport';
import { shownFen } from '../../store/line';
import { START_FEN } from '../../store/model';
import { useBoard } from '../../store/workspace';
import { Btn, Segment, SideSquare } from '../../ui';
import { Coordinates, SquareGrid } from '../BoardParts';
import { PieceImage, pieceName } from '../pieces';
import { closeForBoard, newGame } from './open';
import { allows, EMPTY, endOf, fenOf, FULL, possible, problemOf, put, RIGHTS, setupFrom, shift, toggle, type Setup } from './setup';

const KINDS = ['K', 'Q', 'R', 'B', 'N', 'P'] as const;
const TURNS = [
  { value: 'white', label: <><SideSquare color="white" />White</> },
  { value: 'black', label: <><SideSquare color="black" />Black</> },
] as const;

/** Room for everything but the board, beside it or under it. */
const ROOM = { wide: { across: 332, down: 240 }, narrow: { across: 48, down: 400 } } as const;
const NARROW = 700;
/** How far a press may wander and still be a press. */
const SLACK = 5;

/** What a press on a square does: puts this piece there, takes away what is there, or picks it up. */
type Tool = PieceCode | 'none' | null;

interface Held {
  readonly code: PieceCode;
  /** Null for a piece from a tray. */
  readonly from: string | null;
  readonly x: number;
  readonly y: number;
  dragging: boolean;
}

function sizeFor(width: number, height: number): number {
  const room = width < NARROW ? ROOM.narrow : ROOM.wide;
  return Math.max(224, Math.min(400, Math.floor(Math.min(width - room.across, height - room.down) / 8) * 8));
}

export function SetUpWindow({ onClose }: { readonly onClose: () => void }) {
  const there = useBoard();
  const shown = shownFen(there);
  const { orientation } = there;
  const { width, height } = useViewport();
  const size = sizeFor(width, height);
  // Most positions that somebody wants are nearly the one they are looking at, and an empty board is one press away.
  const [setup, setSetup] = useState<Setup>(() => setupFrom(shown));
  const [tool, setTool] = useState<Tool>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [focus, setFocus] = useState('e1');
  const [drag, setDrag] = useState<{ readonly code: PieceCode; readonly from: string | null; readonly finger: boolean } | null>(null);
  const [status, setStatus] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  const pointer = useRef({ x: 0, y: 0 });

  const cell = size / 8;
  const place = (square: string) => {
    const { col, row } = squareToCell(square, orientation);
    return `translate(${col * cell}px, ${row * cell}px)`;
  };
  const problem = problemOf(setup);
  const ended = problem === null ? endOf(setup) : null;
  const blank = Object.keys(setup.pieces).length === 0;

  const putDown = (square: string, code: PieceCode | null) => {
    setSetup((now) => put(now, square, code));
    setStatus(code ? `${pieceName(code)} on ${square}` : `${square} is empty`);
  };
  const move = (from: string, to: string | null) => {
    const code = setup.pieces[from]!;
    setSetup((now) => shift(now, from, to));
    setPicked(null);
    setStatus(to ? `${pieceName(code)} on ${to}` : `${from} is empty`);
  };
  /** A press on a square, by hand or with Enter. */
  const press = (square: string) => {
    if (tool) putDown(square, tool === 'none' || setup.pieces[square] === tool ? null : tool);
    else if (picked) {
      if (picked === square) setPicked(null);
      else move(picked, square);
    } else if (setup.pieces[square]) {
      setPicked(square);
      setStatus(`${pieceName(setup.pieces[square])} picked up`);
    }
  };
  const putOnBoard = (event: MouseEvent<HTMLButtonElement>) => {
    if (!pasteBoard(fenOf(setup))) return;
    // It is seen from the side it was put together from.
    if (orientation === 'black') flip();
    closeForBoard(event);
  };
  const start = (next: Setup) => {
    setSetup(next);
    setPicked(null);
  };

  // ---------- pointer ----------

  const squareAt = (x: number, y: number) => {
    const { left, top } = board.current!.getBoundingClientRect();
    return pointToSquare(x - left, y - top, size, orientation);
  };
  const moveGhost = () => {
    if (!ghost.current || !root.current) return;
    const { left, top } = root.current.getBoundingClientRect();
    ghost.current.style.transform = `translate(${pointer.current.x - left - cell / 2}px, ${pointer.current.y - top - cell / 2}px)`;
  };
  // The piece must be under the pointer on the very frame it is lifted.
  useLayoutEffect(() => {
    if (drag) moveGhost();
  });
  const hold = (event: ReactPointerEvent<HTMLElement>, code: PieceCode, from: string | null) => {
    pointer.current = { x: event.clientX, y: event.clientY };
    held.current = { code, from, ...pointer.current, dragging: false };
    root.current!.setPointerCapture(event.pointerId);
  };
  const onBoardDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const square = squareAt(event.clientX, event.clientY);
    if (!square || held.current) return;
    setFocus(square);
    if (event.button === 2) {
      putDown(square, null);
      return;
    }
    if (event.button !== 0) return;
    const code = setup.pieces[square];
    // With a piece ready for this square a press puts it down. Anything else that stands there can be dragged.
    if (code && !tool && !picked) hold(event, code, square);
    else press(square);
  };
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const hand = held.current;
    if (!hand) return;
    pointer.current = { x: event.clientX, y: event.clientY };
    if (!hand.dragging) {
      if (Math.hypot(event.clientX - hand.x, event.clientY - hand.y) < SLACK) return;
      hand.dragging = true;
      setDrag({ code: hand.code, from: hand.from, finger: event.pointerType === 'touch' });
    }
    moveGhost();
  };
  const letGo = () => {
    held.current = null;
    setDrag(null);
  };
  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const hand = held.current;
    if (!hand) return;
    letGo();
    const square = squareAt(event.clientX, event.clientY);
    if (!hand.dragging) {
      if (hand.from) press(hand.from);
      else {
        setTool(tool === hand.code ? null : hand.code);
        setPicked(null);
      }
    } else if (hand.from) move(hand.from, square);
    else if (square) putDown(square, hand.code);
  };

  // ---------- keyboard ----------

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && (tool || picked || held.current)) {
      setTool(null);
      setPicked(null);
      letGo();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const square = (event.target as HTMLElement).dataset.square;
    if (!square || event.ctrlKey || event.metaKey || event.altKey) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    const kind = KINDS.find((one) => one === event.key.toUpperCase());
    if (step) {
      const { col, row } = squareToCell(square, orientation);
      const next = cellToSquare(col + step[0]!, row + step[1]!, orientation);
      if (next) {
        setFocus(next);
        board.current!.querySelector<HTMLElement>(`[data-square="${next}"]`)!.focus();
      }
    } else if (event.key === 'Enter' || event.key === ' ') press(square);
    else if (event.key === 'Delete' || event.key === 'Backspace') putDown(square, null);
    // The same letter again is the same piece of the other colour.
    else if (kind) putDown(square, setup.pieces[square] === `w${kind}` ? `b${kind}` : `w${kind}`);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const tray = (side: 'w' | 'b') => (
    <div className="tray" role="group" aria-label={side === 'w' ? 'White pieces' : 'Black pieces'}>
      {KINDS.map((kind) => {
        const code: PieceCode = `${side}${kind}`;
        return (
          <button
            key={kind}
            type="button"
            aria-label={pieceName(code)}
            aria-pressed={tool === code}
            onPointerDown={(event) => event.button === 0 && hold(event, code, null)}
            // A press with the pointer has been dealt with when it was let go.
            onClick={(event) => event.detail === 0 && setTool(tool === code ? null : code)}
          >
            <PieceImage code={code} />
          </button>
        );
      })}
      {side === 'w' ? (
        <button type="button" className="off" aria-label="Take pieces away" data-tip="Take pieces away" aria-pressed={tool === 'none'} onClick={() => setTool(tool === 'none' ? null : 'none')}>
          <Icon name="x" size={18} />
        </button>
      ) : null}
    </div>
  );
  const at = new Map(Object.entries(setup.pieces));
  return (
    <Over label="Set up a position" className="set-up" onClose={onClose}>
      <div ref={root} className="hands" style={{ ['--cell' as string]: `${cell}px`, ['--size' as string]: `${size}px` }} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={letGo} onKeyDown={onKeyDown}>
        <h2>Set up a position</h2>
        <div className="there">
          {tray(orientation === 'white' ? 'b' : 'w')}
          <div className="board-wrap" style={{ width: size, height: size }}>
            <div ref={board} className={`desk still${tool ? ' ready' : ''}${drag ? ' dragging' : ''}`} onPointerDown={onBoardDown} onContextMenu={(event) => event.preventDefault()} data-testid="set-up-board" data-fen={fenOf(setup)}>
              <div className="under" aria-hidden>
                {picked ? <i className="sq held" style={{ transform: place(picked) }} /> : null}
                <Coordinates orientation={orientation} />
              </div>
              <div aria-hidden>
                {[...at].map(([square, code]) => (
                  <div key={square} className={`pc mine${drag?.from === square ? ' lifted' : ''}`} style={{ transform: place(square) }}>
                    <PieceImage code={code} />
                  </div>
                ))}
              </div>
              <SquareGrid orientation={orientation} label="The position" readOnly={false} pieces={at} selected={picked} targets={[]} check={null} stop={focus} />
            </div>
          </div>
          {tray(orientation === 'white' ? 'w' : 'b')}
        </div>
        <div className="how">
          <div className="fills">
            <Btn look="quiet" disabled={blank} onClick={() => start(EMPTY)}>Empty</Btn>
            <Btn look="quiet" onClick={() => start(FULL)}>All pieces</Btn>
            {shown.split(' ')[0] === START_FEN.split(' ')[0] ? null : <Btn look="quiet" onClick={() => start(setupFrom(shown))}>From the board</Btn>}
          </div>
          <div className="asked">
            <b>Who is to move</b>
            <Segment label="Who is to move" value={setup.turn} options={TURNS} onChange={(turn) => setSetup({ ...setup, turn })} />
          </div>
          <div className="asked rights" role="group" aria-label="Can still castle">
            <b>Can still castle</b>
            {RIGHTS.map(({ right, label }) => (
              <button key={right} type="button" role="checkbox" aria-checked={allows(setup, right)} disabled={!possible(setup).includes(right)} onClick={() => setSetup(toggle(setup, right))}>
                <i>{allows(setup, right) ? <Icon name="check" size={14} /> : null}</i>
                {label}
              </button>
            ))}
          </div>
          <p className="wrong" role="status">{blank ? (width < NARROW ? 'Take pieces from the trays.' : 'Take pieces from the trays, or type their letters on a square, twice for Black.') : (problem ?? ended)}</p>
          <div className="acts">
            <Btn look="ink" disabled={problem !== null} onClick={putOnBoard}>Put it on the board</Btn>
            <Btn look="quiet" disabled={problem !== null || ended !== null} onClick={() => newGame(fenOf(setup))}>Play from here</Btn>
            <Btn onClick={closeOver}>Cancel</Btn>
          </div>
        </div>
        {drag ? (
          <div ref={ghost} className={`ghost${drag.finger ? ' finger' : ''}`} aria-hidden>
            <PieceImage code={drag.code} />
          </div>
        ) : null}
        <span className="sr-only" role="status">{status}</span>
      </div>
    </Over>
  );
}
