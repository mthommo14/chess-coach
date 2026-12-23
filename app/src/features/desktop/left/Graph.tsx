import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

import type { ReviewMove } from '@/api/types';

import { barPercent, plyName, scoreText } from '../format';
import type { Grade } from '../reviewModel';

const WIDTH = 400;
const HEIGHT = 86;

/** White's evaluation after every move, on the same scale as the bar. Press or drag to go to a move; the arrow keys step through it. */
export function Graph(props: { readonly moves: readonly ReviewMove[]; readonly ply: number; readonly grade: Grade | null; readonly onSeek: (ply: number) => void }) {
  const { moves, ply, onSeek } = props;
  const root = useRef<HTMLDivElement>(null);
  const total = moves.length;
  const percent = (n: number) => barPercent(n === 0 ? 0 : (moves[n - 1]?.eval_cp ?? 0));
  const x = (n: number) => (total === 0 ? 0 : n / total);
  const edge = Array.from({ length: total + 1 }, (_, n) => `L${(WIDTH * x(n)).toFixed(2)} ${((HEIGHT * (100 - percent(n))) / 100).toFixed(2)}`).join('');
  const plyAt = (event: PointerEvent) => {
    const box = root.current!.getBoundingClientRect();
    return Math.max(0, Math.min(total, Math.round(((event.clientX - box.left) / box.width) * total)));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const to = { ArrowLeft: ply - 1, ArrowDown: ply - 1, ArrowRight: ply + 1, ArrowUp: ply + 1, Home: 0, End: total }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    onSeek(Math.max(0, Math.min(total, to)));
  };
  const move = moves[ply - 1];
  const name = move ? `${plyName(ply, move.san)}, ${scoreText(move.eval_cp)}` : 'Start';
  const costly = props.grade !== null;
  return (
    <div className="graph">
      <div className="graphhead">
        <span>White’s evaluation</span>
        <span>
          {Math.ceil(ply / 2)} / {Math.ceil(total / 2)}
        </span>
      </div>
      <div
        ref={root}
        className="plot"
        role="slider"
        tabIndex={0}
        aria-label="Move in the game"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={ply}
        aria-valuetext={name}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          root.current!.setPointerCapture(event.pointerId);
          onSeek(plyAt(event));
        }}
        onPointerMove={(event) => {
          const n = plyAt(event);
          if (event.buttons === 1 && n !== ply) onSeek(n);
        }}
      >
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden>
          <path className="plot-black" d={`M0 0H${WIDTH}V${HEIGHT}H0Z`} />
          <path className="plot-white" d={`M0 ${HEIGHT}${edge}V${HEIGHT}Z`} />
          <path className="plot-level" vectorEffect="non-scaling-stroke" d={`M0 ${HEIGHT / 2}H${WIDTH}`} />
        </svg>
        <span className={`plot-cursor${costly ? ' costly' : ''}`} style={{ left: `${100 * x(ply)}%` }} />
        <i className={`point${costly ? ' costly' : ''}`} style={{ left: `${100 * x(ply)}%`, top: `${100 - percent(ply)}%` }} />
      </div>
    </div>
  );
}
