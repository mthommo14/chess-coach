// What the scoresheet has besides the moves, by what the board is about: Chapters, Graph or Tally.
import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

import type { Color } from '@/api/types';

import { chanceText } from '../format';
import { Icon } from '../Icon';
import { showInArea } from '../showInArea';
import { useStops } from '../ui';
import { passes, plyAt, plyByKey, type Chapter, type Course, type Tally as Tallied } from './slots';
import { buzz, playSound } from './sound';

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

/**
 * How the game went, as one filled shape, with the moments that decided it. Who is at the bottom of the board is at the
 * bottom here as well. Press to go to a move, or pull along it and the game runs under the finger.
 */
export function Graph({ course, orientation, ply, onSeek }: { readonly course: Course; readonly orientation: Color; /** The move on the board. */ readonly ply: number; readonly onSeek: (ply: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const { total, moments, names } = course;
  const x = (at: number) => (total === 0 ? 0 : (at / total) * 100);
  const y = (share: number) => (orientation === 'white' ? 100 - share : share);
  const seek = (event: PointerEvent, reach?: number) => {
    const { left, width } = root.current!.getBoundingClientRect();
    const to = plyAt(event.clientX - left, width, course, reach);
    if (to === ply) return;
    // Only while it is pulled along: a press goes there without passing anything.
    if (reach !== undefined && passes(ply, to, moments)) {
      playSound('tick');
      buzz(8);
    }
    onSeek(to);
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
  /** The move, or what it was, with White's chance after it. */
  const said = (at: number, name: string) => (course.shares[at] === undefined ? name : `${name}, White ${chanceText(Math.round(course.shares[at]))}`);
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
      aria-valuetext={said(ply, moment?.name ?? names[ply - 1] ?? 'The start')}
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
      <Shape shares={course.shares} total={total} flip={orientation === 'black'} />
      {isDrawn(course) ? <i className="here" style={{ transform: `translateX(${x(ply)}%)` }} /> : null}
      {moments.map((one) => (
        <i key={one.ply} className={`moment ${one.grade}${one === moment ? ' on' : ''}`} data-tip={said(one.ply, one.name)} style={{ left: `${x(one.ply)}%`, top: `${y(course.shares[one.ply] ?? 50)}%` }} />
      ))}
    </div>
  );
}

/** A game that has just ended has no shape yet, and the line of the move on the board would stand there alone. */
const isDrawn = ({ shares, total }: Pick<Course, 'shares' | 'total'>) => shares.length > 1 && total > 0;

/** Drawn once for a game, and not again with every step. */
function Shape({ shares, total, flip }: { readonly shares: readonly number[]; readonly total: number; readonly flip: boolean }) {
  if (!isDrawn({ shares, total })) return null;
  const line = shares.map((share, at) => `${at ? 'L' : 'M'}${((at / total) * 100).toFixed(2)} ${(flip ? share : 100 - share).toFixed(1)}`).join('');
  const end = (((shares.length - 1) / total) * 100).toFixed(2);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <path className="graph-w" d={`${line}L${end} ${flip ? '0L0 0z' : '100L0 100z'}`} />
      <path className="graph-b" d={`${line}L${end} ${flip ? '100L0 100z' : '0L0 0z'}`} />
    </svg>
  );
}

/** How each of them went, in words. */
const WENT = { yes: ', solved first time', no: ', not solved first time', good: ', ended with another good move', skipped: ', skipped' };

/** The puzzles of a set, one row each, with how they went. Pressing one opens it again. */
/** What it has in it is said of the position, and stands beside the count. */
export function Tally({ rows, now, count, children, onOpen }: Tallied & { readonly children?: ReactNode; readonly onOpen: (index: number) => void }) {
  const root = useRef<HTMLOListElement>(null);
  const opened = useRef(false);
  const { list, stop } = useStops(rows.filter(({ reached }) => reached).length, now);
  useEffect(() => {
    showInArea(root.current?.querySelector('[aria-current]'), opened.current ? 'nearest' : 'center');
    opened.current = true;
  }, [now]);
  return (
    <div className="the-set">
      <p className="count"><span>{count}</span>{children}</p>
      {rows.length > 0 ? (
        <ol ref={root} className="tally" aria-label="Puzzles of the set" {...list}>
          {rows.map(({ number, about, went, reached }, index) => (
            <li key={number}>
              <button
                type="button"
                className={index === now ? 'on' : undefined}
                aria-current={index === now || undefined}
                aria-label={`Puzzle ${number}${/^\d/.test(about) ? `, rated ${about}` : about && `, ${about.toLowerCase()}`}${went ? WENT[went] : ''}`}
                disabled={!reached}
                onClick={() => onOpen(index)}
                {...(reached ? stop(index) : null)}
              >
                <small>{number}</small>
                <span className="clip">{about}</span>
                {went === 'skipped' ? <small>Skipped</small> : <Icon name={went === 'no' ? 'x' : went === 'good' ? 'thumbs-up' : 'check'} size={18} className={went ?? ''} />}
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
