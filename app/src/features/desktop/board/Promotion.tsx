import { useEffect, useRef, type KeyboardEvent } from 'react';

import type { PieceCode } from '@/features/board/pieceSvgs';

import { PieceImage } from './pieces';

const PROMOTIONS = ['q', 'n', 'r', 'b'] as const;
const NAMES = { q: 'queen', n: 'knight', r: 'rook', b: 'bishop' } as const;

/** Asks which piece the pawn becomes. Escape and a press beside it leave the pawn where it was. */
export function Promotion({ color, onChoose, onCancel }: { readonly color: 'w' | 'b'; readonly onChoose: (piece: (typeof PROMOTIONS)[number]) => void; readonly onCancel: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.querySelector('button')?.focus(), []);
  useEffect(() => {
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      onCancel();
    };
    document.addEventListener('keydown', onEscape, true);
    return () => document.removeEventListener('keydown', onEscape, true);
  }, [onCancel]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const buttons = [...card.current!.querySelectorAll('button')];
    const step = event.key === 'ArrowRight' || (event.key === 'Tab' && !event.shiftKey) ? 1 : event.key === 'ArrowLeft' || event.key === 'Tab' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(now + step + buttons.length) % buttons.length]?.focus();
  };
  return (
    <div className="promotion" onPointerDown={(event) => event.stopPropagation()} onClick={onCancel} onKeyDown={onKeyDown}>
      <div ref={card} role="dialog" aria-modal aria-label="Promote the pawn" onClick={(event) => event.stopPropagation()}>
        {PROMOTIONS.map((piece) => (
          <button key={piece} type="button" aria-label={`Promote to ${NAMES[piece]}`} onClick={() => onChoose(piece)}>
            <PieceImage code={`${color}${piece.toUpperCase()}` as PieceCode} />
          </button>
        ))}
      </div>
    </div>
  );
}
