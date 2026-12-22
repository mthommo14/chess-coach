import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import type { GameReview } from '@/api/types';

import { barPercent, barText, graphY, scoreText, secondsText } from './format';
import { gradeOf, graphPoints, positionName } from './reviewModel';

/** White's evaluation after every move. Click or drag to go to a move; the arrow keys step through it. */
export function EvalGraph(props: {
  readonly review: GameReview;
  readonly ply: number;
  readonly height: number;
  readonly onSeek: (ply: number) => void;
}) {
  const { review, ply, height } = props;
  const [hover, setHover] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const points = graphPoints(review.moves);
  const total = review.moves.length;
  const y = (cp: number) => graphY(cp) * height;
  const W = 1000;
  const line = points.map((point) => `${(point.x * W).toFixed(1)},${y(point.cp).toFixed(1)}`).join(' ');
  const firstX = ((points[0]?.x ?? 0) * W).toFixed(1);
  const cpAt = (at: number) => review.moves[at - 1]?.eval_cp ?? null;
  const plyAt = (event: PointerEvent) => {
    const box = root.current!.getBoundingClientRect();
    return Math.max(0, Math.min(total, Math.round(((event.clientX - box.left) / box.width) * total)));
  };
  const describe = (at: number) => `${positionName(review, at)}${cpAt(at) === null ? '' : `, ${scoreText(cpAt(at))}`}`;

  const onKeyDown = (event: KeyboardEvent) => {
    const to = { ArrowLeft: ply - 1, ArrowDown: ply - 1, ArrowRight: ply + 1, ArrowUp: ply + 1, Home: 0, End: total }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    props.onSeek(Math.max(0, Math.min(total, to)));
  };

  const dot = cpAt(ply);
  const spent = review.moves[ply - 1]?.spent_s ?? null;
  return (
    <div>
      <div className="between small graph-head">
        <span>Evaluation · White</span>
        <b className="ink">
          {positionName(review, ply)}
          {spent === null ? '' : ` · ${secondsText(spent)} spent`}
        </b>
      </div>
      <div
        ref={root}
        className="graph"
        style={{ height }}
        role="slider"
        tabIndex={0}
        aria-label="Move in the game"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={ply}
        aria-valuetext={describe(ply)}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          root.current!.setPointerCapture(event.pointerId);
          props.onSeek(plyAt(event));
        }}
        onPointerMove={(event) => {
          const at = plyAt(event);
          setHover(at);
          if (event.buttons === 1 && at !== ply) props.onSeek(at);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" aria-hidden>
          <polygon className="graph-area" points={`${firstX},${height / 2} ${line} ${W},${height / 2}`} />
          <path className="graph-zero" d={`M0 ${height / 2}H${W}`} vectorEffect="non-scaling-stroke" />
          <polyline className="graph-line" points={line} vectorEffect="non-scaling-stroke" />
        </svg>
        {review.moves
          .filter((move) => move.stop && (move.mark === 'brilliant' || move.label === 'Mistake' || move.label === 'Blunder'))
          .map((move) => (
            <i key={move.ply} className={`graph-moment grade-${gradeOf(move)}`} style={{ left: `${(100 * move.ply) / total}%`, top: y(move.eval_cp) }} />
          ))}
        {hover !== null && hover !== ply ? (
          <span className="graph-guide" style={{ left: `${(100 * hover) / total}%` }}>
            {/* Slides along with the guide and never past the graph's ends. */}
            <b style={{ transform: `translateX(${(-100 * hover) / total}%)` }}>
              {positionName(review, hover)}
              {cpAt(hover) === null ? '' : ` ${scoreText(cpAt(hover))}`}
            </b>
          </span>
        ) : null}
        <span className="graph-pin" style={{ left: `${(100 * ply) / total}%` }}>
          {dot === null ? null : <i style={{ top: y(dot) }} />}
        </span>
      </div>
      <div className="between small graph-axis" aria-hidden>
        <span>Start</span>
        <span>Move {Math.max(1, Math.ceil(total / 4))}</span>
        <span>{Math.ceil(total / 2)}</span>
      </div>
    </div>
  );
}

/** The upright bar beside the board, White's share at the foot unless the board is turned round. */
export function EvalBar({ cp, flipped }: { readonly cp: number | null; readonly flipped: boolean }) {
  const percent = cp === null ? 50 : barPercent(cp);
  const white = (cp ?? 0) >= 0;
  return (
    <div className={`eval-bar${flipped ? ' eval-flipped' : ''}`} role="img" aria-label={cp === null ? 'No evaluation' : `White ${scoreText(cp)}`}>
      <i style={{ transform: `scaleY(${percent / 100})` }} />
      {cp === null ? null : <b className={white ? 'eval-white' : 'eval-black'}>{barText(cp)}</b>}
    </div>
  );
}
