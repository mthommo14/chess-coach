// What a page of the library is made of: one true sentence, sections of rows or of small boards, and a filter.
import { useEffect, useRef, type FocusEvent, type PointerEvent, type ReactNode } from 'react';

import { Icon } from '../Icon';
import { SmallBoard } from '../Mini';
import type { ThreadColor } from '../threads';
import { MenuBtn, Row, useStops, type MenuItem, type RowProps } from '../ui';

/** The page. `lead` says something that is true about this player today, `about` one line more, and `acts` are two buttons at most. */
export function Page({ lead, about, acts, children }: { readonly lead: ReactNode; readonly about?: ReactNode; readonly acts?: ReactNode; readonly children?: ReactNode }) {
  return (
    <div className="page">
      <h1 className="lead">{lead}</h1>
      {about ? <p className="about">{about}</p> : null}
      {acts ? <div className="acts">{acts}</div> : null}
      {children}
    </div>
  );
}

/** A part of the page with its head. `filter` stands at the right of the head, `about` under what is in the section. */
export function Section({ title, detail, filter, about, children }: {
  readonly title: string;
  /** A few quiet words beside the title. */
  readonly detail?: ReactNode;
  readonly filter?: ReactNode;
  readonly about?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <section className="section" aria-label={title}>
      <header>
        <h2>{title}</h2>
        {detail ? <small>{detail}</small> : null}
        {filter}
      </header>
      {children}
      {about ? <p className="about">{about}</p> : null}
    </section>
  );
}

/** A quiet word with an arrow, in the head of a section. Its words are the choice that is set. */
export function Filter({ title, items, children }: { readonly title: string; readonly items: readonly MenuItem[]; readonly children: ReactNode }) {
  const set = items.find((item) => item.on);
  return (
    <MenuBtn title={title} items={items} bare className="filter" label={typeof set?.label === 'string' ? `${title}: ${set.label}` : title}>
      {children}
      <Icon name="chevron-down" size={14} />
    </MenuBtn>
  );
}

const POINT_MS = 120;

/** Says which one is pointed at, or has the focus, once it has been for a moment. The board shows it. */
function usePointed(onPoint: ((index: number) => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const last = useRef<string | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const at = (target: EventTarget) => {
    const stop = (target as Element).closest<HTMLElement>('[data-stop]')?.dataset.stop;
    if (stop === undefined || stop === last.current) return;
    last.current = stop;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onPoint?.(Number(stop)), POINT_MS);
  };
  if (!onPoint) return {};
  return {
    // Only a pointer that moves points: a row can also come up under one that lies still, where something was pressed.
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      // A finger that scrolls the list points at nothing.
      if (event.pointerType !== 'touch') at(event.target);
    },
    onFocusCapture: (event: FocusEvent<HTMLElement>) => at(event.target),
    onPointerLeave: () => {
      clearTimeout(timer.current);
      last.current = undefined;
    },
  };
}

/** Rows that open something. The list is one stop of the Tab key, and the arrow keys move in it. */
export function Rows({ label, rows, onPoint }: {
  readonly label: string;
  readonly rows: readonly (RowProps & { readonly id: string })[];
  /** The board can show it before it is opened. */
  readonly onPoint?: (id: string) => void;
}) {
  const { list, stop } = useStops(rows.length, rows.findIndex((row) => row.current));
  const pointed = usePointed(onPoint && ((index) => rows[index] && onPoint(rows[index].id)));
  return (
    <div className="rows" role="group" aria-label={label} {...list} {...pointed}>
      {rows.map(({ id, ...row }, index) => (
        <Row key={id} {...row} stop={stop(index)} />
      ))}
    </div>
  );
}

export interface BoardChoice {
  readonly id: string;
  readonly fen: string;
  readonly flip?: boolean;
  /** Its board is grey until there is a thread about it. */
  readonly color?: ThreadColor | null;
  readonly title: string;
  readonly detail?: ReactNode;
  readonly current?: boolean;
  readonly onClick: () => void;
}

/** Small boards with real pieces, where the choice is made by eye. */
export function Boards({ label, boards, onPoint }: { readonly label: string; readonly boards: readonly BoardChoice[]; readonly onPoint?: (id: string) => void }) {
  const { list, stop } = useStops(boards.length, boards.findIndex((board) => board.current));
  const pointed = usePointed(onPoint && ((index) => boards[index] && onPoint(boards[index].id)));
  return (
    <div className="thumbs" role="group" aria-label={label} {...list} {...pointed}>
      {boards.map((board, index) => (
        <button key={board.id} type="button" className={`thumb${board.current ? ' on' : ''}`} data-thread={board.color ?? 'plain'} aria-current={board.current || undefined} onClick={board.onClick} {...stop(index)}>
          <SmallBoard fen={board.fen} flip={board.flip} />
          <b className="clip">{board.title}</b>
          {board.detail ? <small className="clip">{board.detail}</small> : null}
        </button>
      ))}
    </div>
  );
}

/** One line of a page of settings: what it is, what it does, and the choice at the right. */
export function Setting({ title, about, children }: { readonly title: string; readonly about?: string; readonly children?: ReactNode }) {
  return (
    <div className="set">
      <span>
        <b>{title}</b>
        {about ? <small>{about}</small> : null}
      </span>
      {children}
    </div>
  );
}
