// How accurate the games were: a dot for each, one after another, and the average of twenty running through them with the
// range it is known in. A pointer, a finger or the arrow keys go from game to game, and the board beside the page follows.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import type { GameOutcome, ProgressGame } from '@/api/types';

import { Btn } from '../../ui';
import { averageOf, gameAfter, levelsOf, nearest, resultWords, spotsOf, ticksOf, type Average } from './chart';

/** Won is a full dot, lost a ring and drawn a square, so that nobody has to tell them by their colours. */
function Dot({ outcome, left, top, size, under = false }: {
  readonly outcome: GameOutcome;
  readonly left: number;
  readonly top: number;
  readonly size: number;
  /** It lies further down than the picture goes, and an arrow says so. */
  readonly under?: boolean;
}) {
  const place = { x: `${left}%`, y: `${top}%` };
  if (under) return <svg {...place} overflow="visible"><path className={outcome} d={`M${-size * 1.2} ${-size}h${size * 2.4}L0 ${size * 1.1}z`} /></svg>;
  if (outcome === 'drew') return <rect className="drew" {...place} width={size * 1.7} height={size * 1.7} rx="1.5" transform={`translate(${-size * 0.85} ${-size * 0.85})`} />;
  return <circle className={outcome} cx={place.x} cy={place.y} r={outcome === 'lost' ? size - 0.75 : size} />;
}

const NAMES: readonly (readonly [GameOutcome, string])[] = [['won', 'Won'], ['drew', 'Drawn'], ['lost', 'Lost']];
/** What the dots mean, or the parts of the bars. `line` is for the average, and `under` for the arrows: the lowest line, when there are any. */
export function Legend({ outcomes, bars = false, line, under = null }: { readonly outcomes: ReadonlySet<GameOutcome>; readonly bars?: boolean; readonly line?: string; readonly under?: number | null }) {
  return (
    <ul className="legend">
      {NAMES.filter(([outcome]) => outcomes.has(outcome)).map(([outcome, name]) => (
        <li key={outcome}>
          <svg width="11" height="11" aria-hidden>{bars ? <rect className={outcome} y="0.5" width="11" height="10" rx="2" /> : <Dot outcome={outcome} left={50} top={50} size={4.5} />}</svg>
          {name}
        </li>
      ))}
      {under === null ? null : <li><svg width="11" height="11" aria-hidden><Dot outcome="drew" left={50} top={50} size={4.5} under /></svg>{`Under ${under}`}</li>}
      {line ? <li><svg width="18" height="11" aria-hidden><rect className="range" y="1" width="18" height="9" rx="2" /><path className="average" d="M0 5.5h18" /></svg>{line}</li> : null}
    </ul>
  );
}

const pathOf = (points: readonly Average[], at: (one: Average) => number) => points.map((one) => `${one.left.toFixed(2)} ${at(one).toFixed(2)}`).join('L');
/** A picture that is stretched over the whole chart, where only a line keeps its width. */
const Stretched = ({ of, d }: { readonly of: 'range' | 'average'; readonly d: string }) => (
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%">
    <path className={of} d={d} vectorEffect="non-scaling-stroke" />
  </svg>
);

/** A pointer that only crosses the picture shows nothing on the board. */
const REST_MS = 70;
/** With more games than this their dots are smaller. */
const MANY = 120;

export function AccuracyChart({ games, each, shown, onPoint, onOpen }: {
  /** The oldest first, and at least one. */
  readonly games: readonly ProgressGame[];
  /** The average is of so many. */
  readonly each: number;
  /** The game that is on the board. */
  readonly shown: string | null;
  readonly onPoint: (id: string) => void;
  readonly onOpen: (id: string) => void;
}) {
  const [at, setAt] = useState<number | null>(null);
  /** The words at the dot stand there while something points at it. */
  const [said, setSaid] = useState(false);
  const levels = levelsOf(games);
  const spots = spotsOf(games, levels);
  const bottom = levels.at(-1)!.value;
  const average = averageOf(games, each, levels);
  const last = average.at(-1);
  const on = at ?? games.findIndex(({ id }) => id === shown);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const byTouch = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);

  const go = (index: number) => {
    setAt(index);
    setSaid(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onPoint(games[index]!.id), REST_MS);
  };
  const point = ({ currentTarget, clientX, clientY, pointerType }: PointerEvent<HTMLElement>) => {
    byTouch.current = pointerType === 'touch';
    const box = currentTarget.getBoundingClientRect();
    const index = nearest(spots, ((clientX - box.left) / box.width) * 100, ((clientY - box.top) / box.height) * 100, box.width, box.height);
    if (index !== at || !said) go(index);
  };
  const leave = () => {
    setSaid(false);
    clearTimeout(timer.current);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const from = on < 0 ? games.length - 1 : on;
    const to = gameAfter(event.key, from, games.length);
    if (to !== null) go(to);
    else if (event.key === 'Enter' || event.key === ' ') onOpen(games[from]!.id);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const now = games[on < 0 ? games.length - 1 : on]!;
  const spot = on < 0 ? null : spots[on]!;
  const words = resultWords(now);
  return (
    <>
      <div className="chart">
        <svg className="across" aria-hidden>
          {levels.map(({ value, top }) => <line key={value} x1="0" x2="100%" y1={`${top}%`} y2={`${top}%`} />)}
        </svg>
        {levels.map(({ value, top }) => <small key={value} className="level" style={{ top: `${top}%` }} aria-hidden>{value}</small>)}
        <div
          className="plot"
          role="slider"
          tabIndex={0}
          aria-label="Your games, one after another"
          aria-valuemin={1}
          aria-valuemax={games.length}
          aria-valuenow={on < 0 ? games.length : on + 1}
          aria-valuetext={`${words}, accuracy ${now.accuracy.toFixed(0)}`}
          onPointerDown={point}
          onPointerMove={point}
          onPointerLeave={leave}
          onPointerCancel={leave}
          onFocus={({ currentTarget }) => currentTarget.matches(':focus-visible') && go(on < 0 ? games.length - 1 : on)}
          onBlur={leave}
          onKeyDown={onKeyDown}
          // A finger looks first: what opens the game is under the picture.
          onClick={() => !byTouch.current && at !== null && onOpen(games[at]!.id)}
        >
          <svg className={games.length > MANY ? 'many' : undefined} width="100%" height="100%" aria-hidden>
            {spot ? <line className="at" x1={`${spot.left}%`} x2={`${spot.left}%`} y1="0" y2="100%" /> : null}
            {last ? <Stretched of="range" d={`M${pathOf(average, ({ over }) => over)}L${pathOf([...average].reverse(), ({ under }) => under)}z`} /> : null}
            {games.map(({ id, outcome, accuracy }, index) => <Dot key={id} outcome={outcome} left={spots[index]!.left} top={spots[index]!.top} size={games.length > MANY ? 3.5 : 4.5} under={accuracy < bottom} />)}
            {last ? <Stretched of="average" d={`M${pathOf(average, ({ top }) => top)}`} /> : null}
            {spot ? <circle className="picked" cx={`${spot.left}%`} cy={`${spot.top}%`} r="9" /> : null}
          </svg>
          {spot && said ? (
            <div className={`of-dot${spot.left > 66 ? ' to-left' : spot.left < 34 ? ' to-right' : ''}${spot.top < 34 ? ' below' : ''}`} style={{ left: `${spot.left}%`, top: `${spot.top}%` }} aria-hidden>
              <b>{now.accuracy.toFixed(0)}</b>
              <span>{words}</span>
            </div>
          ) : null}
        </div>
        {last ? <b className="now" style={{ top: `${last.top}%` }} aria-hidden>{last.value.toFixed(0)}</b> : null}
        {ticksOf(games).map(({ left, label }) => <small key={left} className="tick-day" style={{ left: `${left}%` }} aria-hidden>{label}</small>)}
      </div>
      <div className="of-phone">
        {spot ? (
          <>
            <span><b>{words}</b><small>{`Accuracy ${now.accuracy.toFixed(0)}`}</small></span>
            <Btn low onClick={() => onOpen(now.id)}>Go through it</Btn>
          </>
        ) : <small>Touch a dot to see its game.</small>}
      </div>
    </>
  );
}
