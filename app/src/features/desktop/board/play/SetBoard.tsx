// The big board while a position is put together on it: pieces are pressed or dragged from the trays on the leaf beside it,
// moved, taken away with the right button, or put down by their letter. The rules are in setting.ts and setup.ts, and
// Stockfish has nothing to say here.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';

import type { Color } from '@/api/types';
import { cellToSquare, isLightSquare, squareToCell } from '@/features/board/geometry';

import { SquareGrid } from '../BoardParts';
import { Edge } from '../Edge';
import { PieceImage } from '../pieces';
import { drawnOn, ghostIs, letGo, squareAt, take } from './carrying';
import { pressed, putOn, setSetting, undone, useSetting } from './setting';
import { fenOf } from './setup';

const KINDS = ['K', 'Q', 'R', 'B', 'N', 'P'] as const;
const STEPS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function SetBoard({ size, orientation }: { readonly size: number; readonly orientation: Color }) {
  const { setup, tool, picked, drag, over, says } = useSetting();
  const [focus, setFocus] = useState('e1');
  const root = useRef<HTMLDivElement>(null);
  const cell = size / 8;
  const place = (square: string) => {
    const { col, row } = squareToCell(square, orientation);
    return { transform: `translate(${col * cell}px, ${row * cell}px)` };
  };
  useLayoutEffect(() => {
    drawnOn({ at: root.current!, orientation });
    return () => drawnOn(null);
  }, [orientation]);
  // Nothing stays in the hand when the page is left.
  useLayoutEffect(() => letGo, []);

  const goTo = (square: string) => {
    setFocus(square);
    root.current!.querySelector<HTMLElement>(`[data-square="${square}"]`)!.focus({ preventScroll: true });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const square = squareAt(event.clientX, event.clientY);
    if (!square || drag) return;
    // The square is under the hand and under the keyboard, so a letter goes where the last press was.
    event.preventDefault();
    goTo(square);
    if (event.button === 2) return setSetting((now) => putOn(now, square, null));
    if (event.button !== 0) return;
    const code = setup.pieces[square];
    // With a piece ready for this square a press puts it down. Anything else that stands there can be dragged.
    if (code && !tool && !picked) take(event, code, square);
    else setSetting((now) => pressed(now, square));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key } = event;
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'z') setSetting(undone);
    else if (key === 'Escape' && (tool || picked || drag)) {
      letGo();
      setSetting((now) => ({ ...now, tool: null, picked: null }));
    } else {
      const square = (event.target as HTMLElement).dataset.square;
      if (!square || event.ctrlKey || event.metaKey || event.altKey) return;
      const step = STEPS[key];
      const kind = KINDS.find((one) => one === key.toUpperCase());
      if (step) {
        const { col, row } = squareToCell(square, orientation);
        const next = cellToSquare(col + step[0], row + step[1], orientation);
        if (next) goTo(next);
      } else if (key === 'Enter' || key === ' ') setSetting((now) => pressed(now, square));
      else if (key === 'Delete' || key === 'Backspace') setSetting((now) => putOn(now, square, null));
      // The same letter again is the same piece of the other colour.
      else if (kind) setSetting((now) => putOn(now, square, now.setup.pieces[square] === `w${kind}` ? `b${kind}` : `w${kind}`));
      else return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const at = new Map(Object.entries(setup.pieces));
  return (
    <>
      <div className="board-wrap set-board" style={{ width: size, height: size, ['--cell' as string]: `${cell}px` }}>
        <div
          ref={root}
          className={`desk still${tool ? ' ready' : ''}${drag ? ' dragging' : ''}`}
          onPointerDown={onPointerDown}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={onKeyDown}
          data-testid="set-up-board"
          data-fen={fenOf(setup)}
        >
          <div className="under" aria-hidden>
            {picked ? <i className="sq held" style={place(picked)} /> : null}
            {over ? <i className={`sq aim ${isLightSquare(over) ? 'on-l' : 'on-d'}`} style={place(over)} /> : null}
          </div>
          <div aria-hidden>
            {[...at].map(([square, code]) => (
              <div key={square} className={`pc mine${drag?.from === square ? ' lifted' : ''}`} style={place(square)}>
                <PieceImage code={code} />
              </div>
            ))}
          </div>
          <SquareGrid orientation={orientation} label="The position" about="A letter puts a piece down, Delete takes it away" readOnly={false} pieces={at} selected={picked} targets={[]} check={null} stop={focus} />
        </div>
        <span className="sr-only" role="status">{says}</span>
      </div>
      <Edge cp={null} orientation={orientation} hidden numbers={false} />
      {/* Over everything, because it comes from the leaf as well. */}
      {drag
        ? createPortal(
            <div ref={ghostIs} className={`ghost in-hand${drag.finger ? ' finger' : ''}`} style={{ ['--cell' as string]: `${cell}px` }} aria-hidden>
              <PieceImage code={drag.code} />
            </div>,
            document.querySelector('.app') ?? document.body,
          )
        : null}
    </>
  );
}
