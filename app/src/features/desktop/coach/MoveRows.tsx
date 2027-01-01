// The moves of the board in two columns, with what is tried or shown under the move it left from. The Tab key stops once, at
// the move on the board. From there left and right are those of the page: they step, and the focus goes along. Up and down
// are a row. A step draws only the rows that change.
import { memo, useEffect, useLayoutEffect, useRef } from 'react';

import { GradeSign } from '../board/GradeMark';
import { sayMove } from '../format';
import { Icon } from '../Icon';
import { gradeName, isColoured, worthMarking, type Grade } from '../reviewModel';
import { showInArea } from '../showInArea';
import type { Line } from '../store/model';
import { Notation } from '../ui';
import type { Laid } from './branch';
import { rowsOf, type Cell, type SheetRow } from './sheetRows';

/** Over the first row and under the last. `score.css` has the same. */
const PADDING = 6;

/** With room for fewer rows than this the one with the move on the board has no other on both sides of it, and may be the only one. */
const FEW = 3;

/** At an end with moves out of sight behind it the last row fades, and at one with nothing behind it no row does. */
function fade(root: HTMLElement) {
  const { scrollTop, scrollHeight, clientHeight } = root;
  root.toggleAttribute('data-above', scrollTop > 1);
  root.toggleAttribute('data-below', scrollHeight - clientHeight - scrollTop > 1);
}

/** The grades of a row, as one word each, so that a row knows that nothing has changed. */
type Graded = Grade | 'good-move' | null;

export function MoveRows({ line, branch, gradeAt, tried, sentence, onGo, onTried }: {
  /** `point`: the move that the coach shows it for, by its place from 1. */
  readonly line: Pick<Line, 'start' | 'moves' | 'cursor'> & { readonly point?: number | null };
  readonly branch: Laid | null;
  /** How good a move of the line was, and one of the branch, by its place from 0. */
  readonly gradeAt: (index: number) => Graded;
  readonly tried: (index: number) => Graded;
  /** What stands there while there are no moves. */
  readonly sentence: string | null;
  readonly onGo: (ply: number) => void;
  readonly onTried: (ply: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const opened = useRef(false);
  const { start, moves, cursor, point = null } = line;
  const rows = rowsOf({ start, moves }, branch);
  // At the start of a branch the board shows the move that it left from.
  const inBranch = branch !== null && branch.at > 0;
  const at = inBranch ? 0 : branch ? branch.from : cursor;
  const shown = inBranch ? `tried ${branch.at}` : `${at}`;
  const first = !inBranch && at === 0;
  useLayoutEffect(() => {
    const root = list.current;
    if (root?.contains(document.activeElement)) root.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }, [shown]);
  useEffect(() => {
    showInArea(list.current?.querySelector('[aria-current]'), opened.current ? 'nearest' : 'center');
    opened.current = true;
    if (list.current) fade(list.current);
  }, [shown, moves.length]);
  // A sheet that is pulled or finds another place has more or fewer rows in sight, and that move is one of them. They are
  // whole ones: what is left under the last of them stays empty. A lower sheet moves the rows for it, and they go back from
  // there once there is room, unless somebody has moved them since.
  const none = rows.length === 0;
  useEffect(() => {
    if (none || typeof ResizeObserver === 'undefined') return undefined;
    const root = list.current!;
    let moved = { from: 0, to: 0 };
    const observer = new ResizeObserver(() => {
      const from = root.scrollTop === moved.to ? moved.from : root.scrollTop;
      // There is no row while only a line that the coach shows is on the sheet.
      const row = root.querySelector<HTMLElement>('li:not(.branch)')?.offsetHeight;
      const room = Math.max(0, root.clientHeight - 2 * PADDING);
      root.style.setProperty('--rest', `${row ? room % row : 0}px`);
      root.toggleAttribute('data-few', row !== undefined && room < FEW * row);
      if (from !== root.scrollTop) root.scrollTop = from;
      showInArea(root.querySelector('[aria-current]'), 'nearest');
      moved = { from, to: root.scrollTop };
      fade(root);
    });
    observer.observe(root, { box: 'border-box' });
    return () => observer.disconnect();
  }, [none]);
  if (none) return <div className="moves empty">{sentence ? <p>{sentence}</p> : null}</div>;
  const least = rows.flatMap((row) => (row.kind === 'pair' ? [row.white?.ply ?? row.black?.ply ?? 0] : []))[0] ?? 0;
  const inRow = (row: SheetRow & { kind: 'pair' }, ply: number) => ply > 0 && (row.white?.ply === ply || row.black?.ply === ply);
  return (
    <ol
      ref={list}
      className="moves"
      data-moves
      aria-label="Moves"
      onScroll={(event) => fade(event.currentTarget)}
      onKeyDown={(event) => {
        const way = { ArrowUp: -2, ArrowDown: 2 }[event.key];
        if (!way || event.altKey || event.ctrlKey || event.metaKey) return;
        // A wide sheet has two moves of each side in a row (score.css).
        const by = inBranch ? way : way * getComputedStyle(event.currentTarget).gridTemplateColumns.split(' ').length;
        event.preventDefault();
        event.stopPropagation();
        if (inBranch) onTried(Math.max(1, Math.min(branch.moves.length, branch.at + by)));
        else onGo(Math.max(0, Math.min(moves.length, at + by)));
      }}
    >
      {rows.map((row) =>
        row.kind === 'pair' ? (
          <Pair
            key={row.number}
            number={row.number}
            ply={row.ply}
            white={row.white?.san ?? null}
            black={row.black?.san ?? null}
            on={inRow(row, at) ? at : 0}
            stop={inRow(row, at) ? at : first && inRow(row, least) ? least : 0}
            point={point !== null && inRow(row, point) ? point : 0}
            grades={`${row.white ? (gradeAt(row.white.ply - 1) ?? '') : ''} ${row.black ? (gradeAt(row.black.ply - 1) ?? '') : ''}`}
            onGo={onGo}
          />
        ) : (
          <li key="tried" className="branch">
            {row.moves.map((one) => (
              // A move and its number go to the next line together.
              <span key={one.ply}>
                <Move cell={one} number={one.number} grade={tried(one.ply - 1)} on={inBranch && one.ply === branch!.at} stop={inBranch && one.ply === branch!.at} point={one.ply === branch!.point} onPress={onTried} />
              </span>
            ))}
          </li>
        ),
      )}
    </ol>
  );
}

/** It is given words and numbers and no objects, so that one with the same moves as before is not drawn again. */
const Pair = memo(function Pair({ number, ply, white, black, on, stop, point, grades, onGo }: {
  readonly number: number;
  /** The place of White's move, also where Black's is the first. */
  readonly ply: number;
  readonly white: string | null;
  readonly black: string | null;
  /** The move of this row that is on the board, the one that the Tab key stops at, and the point of the line; 0 is none of them. */
  readonly on: number;
  readonly stop: number;
  readonly point: number;
  readonly grades: string;
  readonly onGo: (ply: number) => void;
}) {
  const [forWhite, forBlack] = grades.split(' ').map((grade) => (grade || null) as Graded);
  const move = (san: string | null, at: number, dots: string, grade: Graded = null) => (san === null ? <span /> : <Move cell={{ ply: at, san }} grade={grade} on={at === on} stop={at === stop} point={at === point} onPress={onGo} said={`${number}${dots} `} />);
  return (
    <li>
      <span className="num" aria-hidden>{number}</span>
      {move(white, ply, '.', forWhite)}
      {move(black, ply + 1, '...', forBlack)}
    </li>
  );
});

function Move({ cell, number = '', said = number && `${number} `, grade, on, stop, point = false, onPress }: {
  readonly cell: Cell;
  /** Before it, where it is not at the start of the row. */
  readonly number?: string;
  readonly said?: string;
  readonly grade: Graded;
  readonly on: boolean;
  readonly stop: boolean;
  readonly point?: boolean;
  readonly onPress: (ply: number) => void;
}) {
  const graded = grade === 'good-move' ? null : grade;
  // The good move of a puzzle has the thumb that it has on the board and in the list of the set.
  const symbol = grade === 'good-move' ? <Icon name="thumbs-up" size={14} /> : grade && worthMarking(grade) ? <GradeSign grade={grade} /> : undefined;
  return (
    <>
      {number ? <span className="num" aria-hidden>{number}</span> : null}
      <button
        type="button"
        className={`ply${symbol ? ` ${grade}` : ''}${on ? ' on' : ''}${graded && isColoured(graded) ? ' bad' : ''}${point ? ' point' : ''}`}
        aria-label={`${said}${sayMove(cell.san)}${symbol ? `, ${graded ? gradeName(graded).toLowerCase() : 'good move'}` : ''}${point ? ', the point of the line' : ''}`}
        aria-current={on || undefined}
        tabIndex={stop ? 0 : -1}
        onClick={() => onPress(cell.ply)}
      >
        <Notation san={cell.san} />
        {symbol ? <em>{symbol}</em> : null}
      </button>
    </>
  );
}
