import { useEffect, useLayoutEffect, useRef } from 'react';

import { sayMove } from '../format';
import { gradeName, GRADE_SYMBOL } from '../reviewModel';
import { Notation } from '../ui';
import type { Ply } from './plies';

/** Where in the width of the line the move on the board stands: most of what is seen has been played. */
const HERE = 0.72;

const currentIn = (line: HTMLElement) => line.querySelector<HTMLElement>('[aria-current]');

function place(line: HTMLElement) {
  const now = currentIn(line);
  line.scrollLeft = now ? now.offsetLeft - line.clientWidth * HERE : 0;
  // What is cut off fades out at that end.
  line.toggleAttribute('data-before', line.scrollLeft > 0);
  line.toggleAttribute('data-after', line.scrollLeft + line.clientWidth < line.scrollWidth - 1);
}

/**
 * The moves on one line, the one on the board filled. It scrolls by itself. The Tab key stops once, at the move on the
 * board, and from there the arrow keys are those of the page: they step, and the focus goes along.
 */
export function Line({ plies, at, point = null, sentence, onPick }: {
  readonly plies: readonly Ply[];
  /** How many of them are on the board. */
  readonly at: number;
  /** The one that what the coach shows is about, with more after it. */
  readonly point?: number | null;
  /** What stands there while there are no moves. */
  readonly sentence: string | null;
  readonly onPick: (at: number) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const count = plies.length;
  // The grades come later than the moves, and make them wider.
  useLayoutEffect(() => place(root.current!), [at, plies]);
  useLayoutEffect(() => {
    const line = root.current!;
    if (line.contains(document.activeElement)) currentIn(line)?.focus({ preventScroll: true });
  }, [at, count]);
  // So does the font, and another width puts another part of it in sight.
  useEffect(() => {
    const line = root.current!;
    const again = () => place(line);
    const watch = new ResizeObserver(again);
    watch.observe(line);
    void document.fonts.ready.then(again);
    return () => watch.disconnect();
  }, []);
  const stop = at === 0 ? 1 : at;
  return (
    <div ref={root} className="line" role={count > 0 ? 'group' : undefined} aria-label={count > 0 ? 'Moves' : undefined}>
      {count === 0 && sentence ? <span className="clip">{sentence}</span> : null}
      {plies.map((ply) => (
        <Move key={ply.at} ply={ply} current={ply.at === at} later={ply.at > at} point={ply.at === point} stop={ply.at === stop} onPick={onPick} />
      ))}
    </div>
  );
}

function Move({ ply, current, later, point, stop, onPick }: { readonly ply: Ply; readonly current: boolean; readonly later: boolean; readonly point: boolean; readonly stop: boolean; readonly onPick: (at: number) => void }) {
  const { san, number, grade } = ply;
  const symbol = grade ? GRADE_SYMBOL[grade] : undefined;
  return (
    <>
      {number ? (
        <span className="num" aria-hidden>
          {number}
        </span>
      ) : null}
      <button
        type="button"
        className={`ply${current ? ' on' : ''}${later ? ' later' : ''}${point ? ' point' : ''}`}
        aria-label={`${number ? `${number} ` : ''}${sayMove(san)}${grade && symbol ? `, ${gradeName(grade).toLowerCase()}` : ''}${point ? ', the point of the line' : ''}`}
        aria-current={current || undefined}
        tabIndex={stop ? 0 : -1}
        onClick={() => onPick(ply.at)}
      >
        <Notation san={san} />
        {symbol ? <em className={grade!}>{symbol}</em> : null}
      </button>
    </>
  );
}
