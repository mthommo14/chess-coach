// The row that says what the board is about: Chapters, Graph or Pips.
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

import { useStops } from '../ui';
import { plyAt, plyByKey, type Chapter, type Course, type Pips as Pipped } from './slots';

export const Slot = ({ children }: { readonly children?: ReactNode }) => <div className="slot">{children}</div>;

/** The parts of a lesson and how far along each is. Pressing one goes there. */
export function Chapters({ chapters, onGo }: { readonly chapters: readonly Chapter[]; readonly onGo: (id: string) => void }) {
  const { list, stop } = useStops(chapters.length, chapters.findIndex((one) => one.current));
  return (
    <div className="chapters" role="group" aria-label="Parts of the lesson" {...list}>
      {chapters.map(({ id, name, done, current }, index) => (
        <button key={id} type="button" className={current ? 'on' : undefined} aria-current={current ? 'step' : undefined} aria-label={`${name}, ${done === 1 ? 'done' : `${Math.round(done * 100)}% done`}`} onClick={() => onGo(id)} {...stop(index)}>
          <i>
            <u style={{ transform: `scaleX(${done})` }} />
          </i>
          {name}
        </button>
      ))}
    </div>
  );
}

/** How the game went for White, as one filled shape, with the moments that decided it. Press or drag to go to a move. */
export function Graph({ course, ply, onSeek }: { readonly course: Course; /** The move on the board. */ readonly ply: number; readonly onSeek: (ply: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const { total, moments, names } = course;
  const x = (at: number) => (total === 0 ? 0 : (at / total) * 100);
  const seek = (event: PointerEvent, reach?: number) => {
    const { left, width } = root.current!.getBoundingClientRect();
    const to = plyAt(event.clientX - left, width, course, reach);
    if (to !== ply) onSeek(to);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const to = plyByKey(event.key, ply, course);
    if (to === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (to !== ply) onSeek(to);
  };
  const moment = moments.find((one) => one.ply === ply);
  return (
    <div
      ref={root}
      className="graph"
      role="slider"
      tabIndex={0}
      aria-label="How the game went"
      aria-valuemin={0}
      aria-valuemax={names.length}
      aria-valuenow={ply}
      aria-valuetext={moment?.name ?? names[ply - 1] ?? 'The start'}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        root.current!.setPointerCapture(event.pointerId);
        seek(event);
      }}
      onPointerMove={(event) => {
        // While it is dragged every move counts, and a moment does not hold on to the pointer.
        if (event.buttons === 1 && root.current!.hasPointerCapture(event.pointerId)) seek(event, 2);
      }}
    >
      <Shape shares={course.shares} total={total} />
      <i className="here" style={{ transform: `translateX(${x(ply)}%)` }} />
      {moments.map((one) => (
        <i key={one.ply} className={`moment ${one.grade}`} data-tip={one.name} style={{ left: `${x(one.ply)}%`, top: `${100 - (course.shares[one.ply] ?? 50)}%` }} />
      ))}
    </div>
  );
}

/** Drawn once for a game, and not again with every step. */
function Shape({ shares, total }: { readonly shares: readonly number[]; readonly total: number }) {
  if (shares.length < 2 || total === 0) return null;
  const line = shares.map((share, at) => `${at ? 'L' : 'M'}${((at / total) * 100).toFixed(2)} ${(100 - share).toFixed(1)}`).join('');
  const end = (((shares.length - 1) / total) * 100).toFixed(2);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <path className="graph-w" d={`${line}L${end} 100L0 100z`} />
      <path className="graph-b" d={`${line}L${end} 0L0 0z`} />
    </svg>
  );
}

/** Over this many they get narrower, and over the second number only the count is left. */
const NARROW = 12;
const MOST = 24;

/** The puzzles of a set: solved the first time is full, not solved a thin line, still to come pale, the one now has a ring. */
export function Pips({ pips, now, count }: Pipped) {
  const said = (pip: 'yes' | 'no' | 'open') => pips.filter((one) => one === pip).length;
  return (
    <>
      {pips.length > 0 && pips.length <= MOST ? (
        <div className={`pips${pips.length > NARROW ? ' many' : ''}`} role="img" aria-label={`${said('yes')} solved first time, ${said('no')} not, ${said('open')} to come`}>
          {pips.map((pip, index) => (
            <i key={index} className={`pip ${pip}${index === now ? ' on' : ''}`} />
          ))}
        </div>
      ) : null}
      <span className="count">{count}</span>
    </>
  );
}
