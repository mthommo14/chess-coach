// A small board as the coach is shown it: with what the player drew on it.
import { Strokes } from '../board/BoardParts';
import { SmallBoard } from '../Mini';
import type { Stroke } from '../store/model';

export function SmallWithDrawing({ className, tip, size, fen, flip, strokes }: {
  readonly className: string;
  readonly tip?: string;
  readonly size: number;
  readonly fen: string;
  readonly flip: boolean;
  readonly strokes: readonly Stroke[];
}) {
  return (
    <span className={`small-drawn ${className}`} data-tip={tip}>
      <SmallBoard size={size} fen={fen} flip={flip} />
      <Strokes strokes={strokes} orientation={flip ? 'black' : 'white'} />
    </span>
  );
}
