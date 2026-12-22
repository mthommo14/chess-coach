// Small shared parts of the desktop screens, in plain DOM styled by desktop.css.
import { createContext, use, useLayoutEffect, useRef, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';

import { Mark } from './Brand';
import type { DeskLayout } from './geometry';
import { GradeMark } from './GradeMark';
import { gradeName, type Grade } from './reviewModel';

/** Solid shapes inside a 2 pixel margin on a 24 by 24 grid. Anything less familiar is written as a word. */
const ICONS = {
  start: 'M5 5H8V19H5ZM19 5V19L9 12Z',
  back: 'M16 4L7 12L16 20V16L11.5 12L16 8Z',
  forward: 'M8 4L17 12L8 20V16L12.5 12L8 8Z',
  flip: 'M7 2L2 8H6V19H8.5V8H12ZM17 22L12 16H16V5H18.5V16H22Z',
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 24 }: { readonly name: IconName; readonly size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** One primary to a screen. Plain is text alone, for the row of actions at the foot of the dock. */
  readonly look?: 'primary' | 'secondary' | 'plain' | 'link';
  readonly busy?: boolean;
};

export function Btn({ look = 'secondary', busy = false, className = '', children, disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" className={`btn btn-${look} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="spinner" aria-hidden /> : null}
      <span className="btn-text">{children}</span>
    </button>
  );
}

/** It keeps the focus when it has nothing more to do, so the keyboard is not lost at the last move. */
export function IconBtn({ icon, label, disabled = false, onClick }: { readonly icon: IconName; readonly label: string; readonly disabled?: boolean; readonly onClick: () => void }) {
  return (
    <button type="button" className="icon-btn" aria-label={label} data-tip={label} aria-disabled={disabled || undefined} onClick={disabled ? undefined : onClick}>
      <Icon name={icon} />
    </button>
  );
}

/** A few quiet words beside a title. `strong` is for the one worth acting on. */
export function Tag({ strong = false, children }: { readonly strong?: boolean; readonly children: ReactNode }) {
  return <span className={strong ? 'tag tag-strong' : 'tag'}>{children}</span>;
}

export function Meter({ value, of, label }: { readonly value: number; readonly of: number; readonly label: string }) {
  const percent = of > 0 ? Math.min(100, (100 * value) / of) : 0;
  return (
    <div className="meter" role="img" aria-label={label}>
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}

/** The arrow keys of a group of choices, each a button: they pick the next one and move the focus to it. */
export function pickByKey(event: KeyboardEvent<HTMLElement>, at: number, count: number, pick: (index: number) => void) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (step === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  const next = at === -1 ? 0 : (at + step + count) % count;
  pick(next);
  (event.currentTarget.children[next] as HTMLElement).focus();
}

/** One choice of a few, moved through with the arrow keys. */
export function Choice<T extends string | number>(props: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
}) {
  const at = props.options.findIndex((option) => option.value === props.value);
  return (
    <div
      className="choice"
      role="radiogroup"
      aria-label={props.label}
      onKeyDown={(event) => pickByKey(event, at, props.options.length, (index) => props.onChange(props.options[index]!.value))}
    >
      {props.options.map((option) => {
        const on = option.value === props.value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={props.disabled}
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** A plain message where content would be: nothing yet, or something went wrong. */
export function Blank(props: { readonly title: string; readonly detail?: string | null; readonly action?: ReactNode; readonly alert?: boolean }) {
  return (
    <div className="blank" role={props.alert ? 'alert' : undefined}>
      <Mark />
      <h2>{props.title}</h2>
      {props.detail ? <p>{props.detail}</p> : null}
      {props.action ? <div className="row">{props.action}</div> : null}
    </div>
  );
}

/** Grey bars in the shape of text that is still loading. */
export function Skeleton({ lines = 2, width = '60%' }: { readonly lines?: number; readonly width?: string }) {
  return (
    <div className="skeleton" aria-hidden>
      {Array.from({ length: lines }, (_, index) => (
        <i key={index} style={{ width: index === 0 ? width : `calc(${width} * ${0.72 - index * 0.1})` }} />
      ))}
    </div>
  );
}

// ---------- the workspace: a board on the left and a dock on the right ----------

export const DeskContext = createContext<DeskLayout | null>(null);

export function useDesk(): DeskLayout {
  const value = use(DeskContext);
  if (!value) throw new Error('useDesk must be used inside the desktop shell');
  return value;
}

export function Workspace(props: {
  readonly above: ReactNode;
  /** Left out while there is no position: the empty board holds its place. */
  readonly board?: ReactNode;
  readonly below: ReactNode;
  readonly bar?: ReactNode;
  readonly dockLabel: string;
  readonly children: ReactNode;
}) {
  const at = useDesk();
  return (
    <div className="workspace" style={{ height: at.height }}>
      <section className="stage" aria-label="Board">
        <div className="frame" style={{ left: at.left, top: at.top, width: at.board }}>
          <div className="strip">{props.above}</div>
          <div className="board-slot" style={{ height: at.board }}>
            {props.bar}
            {props.board ?? <div className="board board-empty" />}
          </div>
          <div className="strip">{props.below}</div>
        </div>
      </section>
      <section className="dock" aria-label={props.dockLabel} tabIndex={-1}>
        {props.children}
      </section>
    </div>
  );
}

/** Set while the heading that had the focus is replaced by the next one, as when a screen has loaded. */
let handedOn = false;

export function DockHead(props: { readonly title: string; readonly level?: 1 | 2; readonly children?: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const heading = title.current;
    if (handedOn) heading?.focus({ preventScroll: true });
    return () => {
      handedOn = heading !== null && document.activeElement === heading;
      queueMicrotask(() => (handedOn = false));
    };
  }, []);
  return (
    <div className="dock-head">
      {props.level === 2 ? <h2>{props.title}</h2> : <h1 ref={title} tabIndex={-1}>{props.title}</h1>}
      <div className="row">{props.children}</div>
    </div>
  );
}

const SETTLE_MS = 300;

/** The buttons at the foot of the dock. Give each set of them its own `key`: one that has just taken another's place
    ignores presses for a moment, because the second half of a double click was meant for the button before. */
export function Foot({ className = '', children }: { readonly className?: string; readonly children: ReactNode }) {
  const since = useRef(0);
  useLayoutEffect(() => {
    since.current = performance.now();
  }, []);
  return (
    <div
      className={`dock-foot ${className}`}
      onClickCapture={(event) => {
        if (performance.now() - since.current < SETTLE_MS) event.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}

export function Turn({ fen }: { readonly fen: string }) {
  const black = fen.split(' ')[1] === 'b';
  return (
    <span className="turn">
      <i className={`stone stone-${black ? 'black' : 'white'}`} />
      <b>{black ? 'Black' : 'White'} to move</b>
    </span>
  );
}

/** The coach's words beside the pair: a short heading, with a move's grade and score when it is about one. */
export function CoachNote(props: {
  readonly title: string;
  readonly grade?: Grade | null;
  /** Names the grade after the title, for a title that is only the move. */
  readonly named?: boolean;
  readonly score?: string | null;
  readonly children: ReactNode;
}) {
  const { grade } = props;
  return (
    <div className="say">
      <Mark />
      <div className="bubble" role="status">
        <div className="bubble-head">
          <h2>
            {grade ? <GradeMark grade={grade} /> : null}
            <span>{props.title}</span>
            {grade && props.named ? <span className={`verdict grade-${grade}`}>{gradeName(grade)}</span> : null}
          </h2>
          {props.score ? <b className="score">{props.score}</b> : null}
        </div>
        {props.children}
      </div>
    </div>
  );
}
