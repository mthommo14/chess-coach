import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { useHandedOn } from './focus';
import { barPercent, barText, graphY, plyName, scoreText, secondsText } from './format';
import { gradeName, type Costly, type Grade } from './reviewModel';

const percent = (share: number) => `${(100 * share).toFixed(2)}%`;
const y = (cp: number) => (100 * graphY(cp)).toFixed(2);

export interface GraphMove {
  readonly ply: number;
  readonly san: string;
  /** White's evaluation after the move; null while it is not known. */
  readonly eval_cp: number | null;
}

/** White's win chance after every move. Click or drag to go to a move; the arrow keys step through it. */
export function EvalGraph(props: {
  readonly moves: readonly GraphMove[];
  readonly ply: number;
  readonly grade: Grade | null;
  /** How long the move on the board took. */
  readonly spent: number | null;
  /** The moves worth a dot of their own. */
  readonly costly: readonly Costly[];
  readonly onSeek: (ply: number) => void;
}) {
  const { moves, ply, onSeek } = props;
  const [hover, setHover] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // The start of a game has a graph of its own, in another place.
  const slider = useRef<HTMLDivElement>(null);
  useHandedOn(slider, 'graph');
  const total = moves.length;
  const at = (n: number) => moves[n - 1] ?? null;
  const name = (n: number) => (at(n) ? plyName(n, at(n)!.san) : 'Start');
  const left = (n: number) => percent(total === 0 ? 0 : n / total);
  const first = y(moves[0]?.eval_cp ?? 0);
  const edge = moves.map((move) => `${((100 * move.ply) / total).toFixed(2)},${y(move.eval_cp ?? 0)}`).join(' ');
  const plyAt = (event: PointerEvent) => {
    const box = root.current!.getBoundingClientRect();
    return Math.max(0, Math.min(total, Math.round(((event.clientX - box.left) / box.width) * total)));
  };
  const score = (n: number) => (at(n)?.eval_cp == null ? '' : scoreText(at(n)!.eval_cp));
  const graded = (n: number) => props.costly.find((one) => one.ply === n)?.grade;

  const onKeyDown = (event: KeyboardEvent) => {
    const to = { ArrowLeft: ply - 1, ArrowDown: ply - 1, ArrowRight: ply + 1, ArrowUp: ply + 1, Home: 0, End: total }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    onSeek(Math.max(0, Math.min(total, to)));
  };

  const on = at(ply);
  return (
    <div className="chart">
      <div className="between">
        <small>White’s win chance</small>
        <small className="bits">
          <span>{name(ply)}</span>
          {props.spent === null ? null : <span>{secondsText(props.spent)} spent</span>}
        </small>
      </div>
      <div
        ref={root}
        className="plot"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          root.current!.setPointerCapture(event.pointerId);
          onSeek(plyAt(event));
        }}
        onPointerMove={(event) => {
          const n = plyAt(event);
          setHover(n);
          if (event.buttons === 1 && n !== ply) onSeek(n);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polygon points={`0,100 0,${first} ${edge} 100,100`} />
          <path className="quarters" d="M0 25H100M0 75H100" />
          <path className="level" d="M0 50H100" />
        </svg>
        <div
          ref={slider}
          className="plot-slider"
          role="slider"
          tabIndex={0}
          aria-label="Move in the game"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={ply}
          aria-valuetext={`${name(ply)}${score(ply) ? `, ${score(ply)}` : ''}`}
          onKeyDown={onKeyDown}
        />
        <span className={`cursor ${props.grade ?? ''}`} style={{ left: left(ply) }} />
        {props.costly
          .filter((one) => one.ply !== ply)
          .map((one) => (
            <button
              key={one.ply}
              type="button"
              tabIndex={-1}
              className={`dot ${one.grade}`}
              aria-label={`${name(one.ply)}, ${gradeName(one.grade).toLowerCase()}`}
              style={{ left: left(one.ply), top: `${y(at(one.ply)?.eval_cp ?? 0)}%` }}
              // The dot is its own move, however narrow the moves beside it are.
              onPointerMove={(event) => {
                event.stopPropagation();
                setHover(one.ply);
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => onSeek(one.ply)}
            />
          ))}
        {on ? <i className={`dot current ${props.grade ?? ''}`} style={{ left: left(ply), top: `${y(on.eval_cp ?? 0)}%` }} /> : null}
        {hover === null || (hover === ply && !graded(hover)) ? null : (
          <span className="guide" style={{ left: left(hover) }}>
            {/* Slides along with the guide and never past the graph's ends. */}
            <b style={{ transform: `translateX(-${left(hover)})` }}>
              <span>{name(hover)}</span>
              {score(hover) ? <span>{score(hover)}</span> : null}
              {graded(hover) ? <span className={`grade-name ${graded(hover)}`}>{gradeName(graded(hover)!)}</span> : null}
            </b>
          </span>
        )}
      </div>
      <div className="between" aria-hidden>
        <small>Start</small>
        <small>Move {Math.max(1, Math.ceil(total / 4))}</small>
        <small>{Math.ceil(total / 2)}</small>
      </div>
    </div>
  );
}

/** The upright bar beside the board: White's win chance, at the foot unless the board is turned round. */
export function EvalBar({ cp, flipped }: { readonly cp: number | null; readonly flipped: boolean }) {
  const text = cp === null ? null : barText(cp);
  return (
    <div className={`eval${flipped ? ' flipped' : ''}${(cp ?? 0) >= 0 ? ' positive' : ''}`} role="img" aria-label={cp === null ? 'No evaluation' : `White ${scoreText(cp)}`}>
      <i style={{ transform: `scaleY(${(cp === null ? 50 : barPercent(cp)) / 100})` }} />
      {/* A mate in ten or more is the one score too wide for the bar. */}
      <b className={text?.startsWith('M') && text.length > 2 ? 'tight' : undefined}>{text}</b>
    </div>
  );
}
