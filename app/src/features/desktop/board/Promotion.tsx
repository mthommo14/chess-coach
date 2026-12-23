import { useEffect, useRef, type KeyboardEvent } from 'react';

import type { Color } from '@/api/types';
import { squareToCell } from '@/features/board/geometry';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { useOver } from '../over';
import { PieceImage } from './pieces';

const PIECES = ['q', 'n', 'r', 'b'] as const;
const NAMES = { q: 'queen', n: 'knight', r: 'rook', b: 'bishop' } as const;

/**
 * Asks which piece the pawn becomes, in a column over its file: the queen on the last square, the rest inwards.
 * The first letter of a piece chooses it. Escape, the browser's Back and a press beside the column put the pawn back.
 */
export function Promotion(props: {
  readonly square: string;
  readonly orientation: Color;
  readonly onChoose: (piece: (typeof PIECES)[number]) => void;
  readonly onCancel: () => void;
}) {
  const { square, orientation, onChoose, onCancel } = props;
  const column = useRef<HTMLDivElement>(null);
  /** The press that asked the question must not answer it as well: on a touch screen its click comes after the column is there. */
  const pressed = useRef(false);
  useEffect(() => {
    // After the press that brought it here, or the browser takes the focus away again.
    const timer = setTimeout(() => column.current?.querySelector('button')?.focus({ preventScroll: true }));
    return () => clearTimeout(timer);
  }, []);
  useOver(1, onCancel);
  const { col, row } = squareToCell(square, orientation);
  const up = row === 7;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    const named = PIECES.find((piece) => piece === key.toLowerCase());
    const down = key === 'ArrowDown' || (key === 'Tab' && !event.shiftKey);
    const step = down || key === 'ArrowUp' || key === 'Tab' ? (down === up ? -1 : 1) : 0;
    if (named) onChoose(named);
    else if (key === 'Escape') onCancel();
    else if (step !== 0) {
      const buttons = [...column.current!.querySelectorAll('button')];
      const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(now + step + buttons.length) % buttons.length]?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div className="promotion" onPointerDown={onCancel} onContextMenu={(event) => event.preventDefault()} onKeyDown={onKeyDown}>
      <div
        ref={column}
        className={up ? 'up' : undefined}
        role="dialog"
        aria-modal
        aria-label="What does the pawn become?"
        style={{ left: `${col * 12.5}%` }}
        onPointerDown={(event) => {
          event.stopPropagation();
          pressed.current = true;
        }}
      >
        {PIECES.map((piece) => (
          <button key={piece} type="button" aria-label={NAMES[piece]} onClick={(event) => (pressed.current || event.detail === 0) && onChoose(piece)}>
            <PieceImage code={`${square[1] === '8' ? 'w' : 'b'}${piece.toUpperCase()}` as PieceCode} />
          </button>
        ))}
      </div>
    </div>
  );
}
