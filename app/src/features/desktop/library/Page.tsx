// What a page of the library is made of: its name, one true sentence, and parts with rows, small boards or entries. What is
// pointed at in one of them is on the board beside the page, and `UnderBoard` says what that is.
import { Children, createContext, isValidElement, startTransition, use, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useAppearance, wornColor } from '../appearance';
import { Icon, type IconName } from '../Icon';
import { SmallBoard } from '../Mini';
import { wentBack } from '../shell/history';
import { usePick } from '../store/pick';
import { colorToCome } from '../store/threads';
import { MenuBtn, pressed, Row, useStops, type MenuItem, type Press, type RowProps } from '../ui';

// ---------- the page ----------

/**
 * The page. A page of the menu has its `name`, which stands there from the first moment, and under it `lead`: something
 * that is true about this player today. In a place inside a page `lead` is the title itself.
 */
export function Page({ name, lead, about, acts, begin, tools, children }: {
  readonly name?: string;
  readonly lead?: ReactNode;
  /** One line more. */
  readonly about?: ReactNode;
  /** Two buttons at most. */
  readonly acts?: ReactNode;
  /** What begins the thing on the board. It is under the board where there is one, and here on a phone. */
  readonly begin?: ReactNode;
  /** What looks for something on the page, at the right of its title. */
  readonly tools?: ReactNode;
  readonly children?: ReactNode;
}) {
  const title = <h1 className="lead">{name ?? lead}</h1>;
  const band = use(BandPlace);
  const { drawn, more } = useParts(children);
  // All its small boards lie in one wood, that of the thread which begins here, as the board beside the page does.
  const wood = wornColor(useAppearance(), usePick(colorToCome));
  return (
    <div className="page" data-thread={wood}>
      {tools ? <div className="top">{title}<div className="tools">{tools}</div></div> : band ? createPortal(title, band) : title}
      {name && lead ? <p className="today">{lead}</p> : null}
      {about ? <p className="about">{about}</p> : null}
      {begin ? <div className="acts on-phone">{begin}</div> : null}
      {acts ? <div className="acts">{acts}</div> : null}
      {drawn}
      {more ? <div className="skeleton" aria-hidden /> : null}
    </div>
  );
}

/** Whether a page is open. In the frame that answers the press it is not yet: there it has its head, and the board of before. */
export const Opened = createContext(true);

/** A page that opens. What it shows on the board and what is under its head come after the first frame, and nobody waits for them. */
export function Opening({ children }: { readonly children: ReactNode }) {
  // Whoever comes back finds the page as it was, down to where they were in it.
  const [opened, setOpened] = useState(wentBack);
  useEffect(() => {
    const frame = requestAnimationFrame(() => startTransition(() => setOpened(true)));
    return () => cancelAnimationFrame(frame);
  }, []);
  return <Opened value={opened}>{children}</Opened>;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * The parts of a page that opens, one after another. Each is a frame of its own, so that the page goes on growing meanwhile.
 * One that is there stays, wherever an answer brings another one in, and once all of them are there a later one comes at once.
 */
function useParts(children: ReactNode) {
  const opened = use(Opened);
  const parts = Children.toArray(children);
  /** Those that are there, by their keys. Null once all of them are. */
  const [here, setHere] = useState(opened ? null : NONE);
  const waits = here === null ? [] : parts.flatMap((part) => (isValidElement(part) && !here.has(part.key!) ? [part.key!] : []));
  if (opened && here !== null && waits.length === 0) setHere(null);
  const next = waits[0];
  useEffect(() => {
    if (opened && next !== undefined) startTransition(() => setHere((now) => now && new Set([...now, next])));
  }, [opened, next]);
  return { drawn: parts.filter((part) => !isValidElement(part) || !waits.includes(part.key!)), more: waits.length > 0 };
}

/**
 * In a hand the board of a page lies in its corner and does not scroll with it, and this is the room beside it: the way back
 * and the title stand there. Null where the page has none in its corner.
 */
export const BandPlace = createContext<HTMLElement | null>(null);

/** Where `UnderBoard` puts its words: a place of the leaf that does not scroll with the page. */
export const UnderPlace = createContext<HTMLElement | null>(null);

/** What is on the board beside the page: its name, a line or two, and what can be done with it. */
export function UnderBoard({ title, acts, children }: { readonly title: ReactNode; readonly acts?: ReactNode; readonly children?: ReactNode }) {
  const place = use(UnderPlace);
  return (
    place &&
    createPortal(
      <>
        <h2 className="clip">{title}</h2>
        {children ? <p>{children}</p> : null}
        {acts ? <div className="acts">{acts}</div> : null}
      </>,
      place,
    )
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

// ---------- contents ----------

export interface Chapter {
  readonly id: string;
  readonly title: string;
  /** Its name in the strip of a narrow page, where all of them are to be in sight. */
  readonly brief?: string;
  /** How many things there are in it. */
  readonly count?: number;
  readonly current?: boolean;
  readonly onClick: () => void;
}

/** What there is on the page, at its left, and at its right what is open of it. A narrow page has it as a strip on top. */
export function WithContents({ label, chapters, children }: { readonly label: string; readonly chapters: readonly Chapter[]; readonly children: ReactNode }) {
  const at = chapters.findIndex((chapter) => chapter.current);
  const { list, stop } = useStops(chapters.length, at);
  const nav = useRef<HTMLElement>(null);
  const id = chapters[at]?.id;
  // The one that is open is in sight, wherever it was opened from. Only the contents move for that, never the page.
  useLayoutEffect(() => {
    const [box, open] = [nav.current, nav.current?.querySelector<HTMLElement>('[aria-current]')];
    if (!box || !open) return;
    const [outer, inner] = [box.getBoundingClientRect(), open.getBoundingClientRect()];
    if (inner.left < outer.left || inner.right > outer.right) box.scrollLeft += inner.left - outer.left - 48;
    if (inner.top < outer.top || inner.bottom > outer.bottom) box.scrollTop += inner.top - outer.top - 48;
  }, [id]);
  return (
    <div className="with-contents">
      <div>
        <nav ref={nav} className="contents" aria-label={label} {...list}>
          {chapters.map(({ id: key, title, brief, count, current, onClick }, index) => (
            <button key={key} type="button" aria-current={current ? 'page' : undefined} onClick={onClick} {...stop(index)}>
              {brief === undefined ? title : <><span className="brief">{brief}</span><span className="whole">{title}</span></>}
              {count === undefined ? null : <small>{count}</small>}
            </button>
          ))}
        </nav>
        <div>{children}</div>
      </div>
    </div>
  );
}

// ---------- things to open ----------

const POINT_MS = 60;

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
  const leave = () => {
    clearTimeout(timer.current);
    last.current = undefined;
  };
  if (!onPoint) return {};
  return {
    // Only a pointer that moves points: a row can also come up under one that lies still, where something was pressed.
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      // A finger that scrolls the list points at nothing.
      if (event.pointerType !== 'touch') at(event.target);
    },
    onFocusCapture: (event: FocusEvent<HTMLElement>) => at(event.target),
    // Something else can be on the board by the time one comes back to the same one.
    onBlurCapture: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) leave();
    },
    onPointerLeave: leave,
  };
}

/** A list is one stop of the Tab key, the arrow keys move in it, and the board can show each thing before it is opened. */
function useList(things: readonly { readonly id: string; readonly current?: boolean }[], onPoint: ((id: string) => void) | undefined) {
  const { list, stop } = useStops(things.length, things.findIndex((one) => one.current));
  const pointed = usePointed(onPoint && ((index) => things[index] && onPoint(things[index].id)));
  return { list: { ...list, ...pointed }, stop };
}

/** Rows that open something. */
export function Rows({ label, rows, onPoint }: {
  readonly label: string;
  readonly rows: readonly (RowProps & { readonly id: string })[];
  readonly onPoint?: (id: string) => void;
}) {
  const { list, stop } = useList(rows, onPoint);
  return (
    <div className="rows" role="group" aria-label={label} {...list}>
      {rows.map(({ id, ...row }, index) => (
        <Row key={id} {...row} stop={stop(index)} />
      ))}
    </div>
  );
}

/** What there is to read or to learn, two or three beside one another: a board one can recognise, a name, and two lines about it. */
export function Entries({ label, entries, onPoint }: {
  readonly label: string;
  /**
   * One without a position has a sheet with a sign in its place, and that of a page of words when it says none. Where no
   * one has a position or a sign there are only words.
   */
  readonly entries: readonly (RowProps & { readonly id: string; readonly icon?: IconName })[];
  readonly onPoint?: (id: string) => void;
}) {
  const { list, stop } = useList(entries, onPoint);
  const pictured = entries.some((one) => one.fen || one.icon);
  return (
    <div className="entries" role="group" aria-label={label} {...list}>
      {entries.map((one, index) => (
        <button key={one.id} type="button" className={`item${one.current ? ' on' : ''}`} data-ahead={one.ahead} aria-label={one.label} aria-current={one.current || undefined} {...pressed({ opens: one.opens, run: one.onClick })} {...stop(index)}>
          {one.fen ? <SmallBoard size={56} fen={one.fen} flip={one.flip} /> : pictured ? <span className="no-picture"><Icon name={one.icon ?? 'book-open'} /></span> : null}
          <span className="grow">
            <b>{one.title}</b>
            {one.detail ? <small>{one.detail}</small> : null}
          </span>
          {one.end ? <span className="end">{one.end}</span> : null}
        </button>
      ))}
    </div>
  );
}

export interface BoardChoice {
  readonly id: string;
  /** Without a position there is a sheet with a sign in its place. */
  readonly fen?: string | null;
  readonly icon?: IconName;
  readonly flip?: boolean;
  readonly title: string;
  readonly detail?: ReactNode;
  /** What came of it, as a mark on its corner. */
  readonly came?: keyof typeof CAME;
  readonly current?: boolean;
  /** The menu that a press opens. */
  readonly opens?: string;
  readonly onClick: Press['run'];
}

/** Small boards with real pieces, where the choice is made by eye. `inOrder` joins them, one after another. */
export function Boards({ label, boards, inOrder = false, onPoint }: { readonly label: string; readonly boards: readonly BoardChoice[]; readonly inOrder?: boolean; readonly onPoint?: (id: string) => void }) {
  const { list, stop } = useList(boards, onPoint);
  return (
    <div className={`thumbs${inOrder ? ' in-order' : ''}`} role="group" aria-label={label} {...list}>
      {boards.map((board, index) => (
        <button key={board.id} type="button" className={`thumb${board.current ? ' on' : ''}`} aria-current={board.current || undefined} {...pressed({ opens: board.opens, run: board.onClick })} {...stop(index)}>
          {board.fen ? <SmallBoard fen={board.fen} flip={board.flip} /> : <span className="small-board no-picture"><Icon name={board.icon ?? 'book-open'} size={20} /></span>}
          {board.came ? <Came how={board.came} /> : null}
          <b className={inOrder ? undefined : 'clip'}>{board.title}</b>
          {board.detail ? <small className="clip">{board.detail}</small> : null}
        </button>
      ))}
    </div>
  );
}

/** A good move that was not the answer has a thumb, as on the board, and no tick. */
const CAME = { right: 'Right', good: 'A good move', wrong: 'Wrong' } as const;

const Came = ({ how }: { readonly how: keyof typeof CAME }) => (
  <span className={`came ${how}`}>
    <Icon name={how === 'wrong' ? 'x' : how === 'good' ? 'thumbs-up' : 'check'} size={14} />
    <span className="sr-only">{CAME[how]}</span>
  </span>
);

/** The shape of small boards or of entries that are still loading. For rows and words there is `Skeleton`. */
export function Coming({ what, count, label }: { readonly what: 'boards' | 'entries'; readonly count: number; readonly label: string }) {
  return (
    <div className={`skeleton of-${what}`} role="status" aria-label={label}>
      {Array.from({ length: count }, (_, index) => <i key={index} />)}
    </div>
  );
}

// ---------- settings ----------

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
