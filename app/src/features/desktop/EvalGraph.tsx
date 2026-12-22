import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import type { GameReview } from '@/api/types';

import { barPercent, barText, graphY, scoreText, secondsText } from './format';
import { gradeOf, graphPoints, positionName, type Grade } from './reviewModel';

/** The grades worth a dot of their own; the others only have one while they are on the board. */
const TURNS: ReadonlySet<Grade> = new Set(['brilliant', 'inaccuracy', 'mistake', 'blunder', 'missed_mate', 'allowed_mate']);

const percent = (share: number) => `${(100 * share).toFixed(2)}%`;

/** White's evaluation after every move. Click or drag to go to a move; the arrow keys step through it. */
export function EvalGraph(props: { readonly review: GameReview; readonly ply: number; readonly onSeek: (ply: number) => void }) {
  const { review, ply } = props;
  const [hover, setHover] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const points = graphPoints(review.moves);
  const total = review.moves.length;
  const edge = points.map((point) => `${(100 * point.x).toFixed(2)},${(100 * graphY(point.cp)).toFixed(2)}`).join(' ');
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

  const spent = review.moves[ply - 1]?.spent_s ?? null;
  return (
    <div className="graph-group">
      <div className="between">
        <small>Evaluation for White</small>
        <small className="graph-now">
          <span>{positionName(review, ply)}</span>
          {spent === null ? null : <span>{secondsText(spent)} spent</span>}
        </small>
      </div>
      <div
        ref={root}
        className="graph"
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
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polygon className="graph-white" points={`0,100 0,${(100 * graphY(points[0]!.cp)).toFixed(2)} ${edge} 100,100`} />
          <path className="graph-zero" d="M0 50H100" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="graph-cursor" style={{ left: percent(ply / total) }} />
        {review.moves
          .filter((move) => (move.stop && TURNS.has(gradeOf(move))) || move.ply === ply)
          .map((move) => (
            <i
              key={move.ply}
              className={`graph-dot grade-${gradeOf(move)}${move.ply === ply ? ' graph-dot-now' : ''}`}
              style={{ left: percent(move.ply / total), top: percent(graphY(move.eval_cp)) }}
            />
          ))}
        {hover !== null && hover !== ply ? (
          <span className="graph-guide" style={{ left: percent(hover / total) }}>
            {/* Slides along with the guide and never past the graph's ends. */}
            <b style={{ transform: `translateX(-${percent(hover / total)})` }}>
              {positionName(review, hover)}
              {cpAt(hover) === null ? '' : ` ${scoreText(cpAt(hover))}`}
            </b>
          </span>
        ) : null}
      </div>
      <div className="between graph-axis" aria-hidden>
        <small>Start</small>
        <small>Move {Math.max(1, Math.ceil(total / 4))}</small>
        <small>{Math.ceil(total / 2)}</small>
      </div>
    </div>
  );
}

/** The upright bar beside the board, White's share at the foot unless the board is turned round. */
export function EvalBar({ cp, flipped }: { readonly cp: number | null; readonly flipped: boolean }) {
  const text = cp === null ? null : barText(cp);
  return (
    <div className={`eval-bar${flipped ? ' eval-flipped' : ''}`} role="img" aria-label={cp === null ? 'No evaluation' : `White ${scoreText(cp)}`}>
      <i style={{ transform: `scaleY(${(cp === null ? 50 : barPercent(cp)) / 100})` }} />
      {/* A mate in ten or more is the one score too wide for the bar. */}
      <b className={`${(cp ?? 0) >= 0 ? 'eval-white' : 'eval-black'}${text?.startsWith('M') && text.length > 2 ? ' eval-small' : ''}`}>{text}</b>
    </div>
  );
}
