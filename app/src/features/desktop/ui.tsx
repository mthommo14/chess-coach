// Small shared parts of the desktop screens, in plain DOM styled by desktop.css.
import { createContext, use, useId, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';

import type { DeskLayout } from './geometry';

const PATHS = {
  coach: 'M4 4h16v13H9l-5 4z M8 9h8 M8 13h5',
  games: 'M5 4h14v16H5z M9 8h6 M9 12h6 M9 16h4',
  puzzles: 'M4 4h6a2.5 2.5 0 1 1 5 0h5v6a2.5 2.5 0 1 0 0 5v5h-6a2.5 2.5 0 1 0-5 0H4v-5a2.5 2.5 0 1 0 0-5z',
  openings: 'M12 6c-2-1.6-5-2-8-2v14c3 0 6 .4 8 2 2-1.6 5-2 8-2V4c-3 0-6 .4-8 2z M12 6v14',
  progress: 'M4 4v16h16 M8 15l4-5 3 2 5-7',
  appearance: 'M3 3h18v18H3z M3 12h18 M12 3v18 M6 6h3v3H6z M15 15h3v3h-3z',
  moon: 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1',
  edit: 'M12 5H4v15h15v-8 M17 3l4 4-10 10H7v-4z',
  right: 'M9 5l7 7-7 7',
  left: 'M15 5l-7 7 7 7',
  down: 'M5 9l7 7 7-7',
  reset: 'M4 10a8 8 0 1 1 1 7 M4 4v6h6',
  flip: 'M7 20V4L3 8 M17 4v16l4-4',
  next: 'M4 12h16 M13 5l7 7-7 7',
  external: 'M6 18 18 6 M7 6h11v11',
  plus: 'M12 4v16 M4 12h16',
  hint: 'M9 21h6 M9 17c0-3-4-4-4-8a7 7 0 1 1 14 0c0 4-4 5-4 8Z',
  refresh: 'M20 11a8 8 0 0 0-14-4L4 9 M4 4v5h5 M4 13a8 8 0 0 0 14 4l2-2 M20 20v-5h-5',
  close: 'M6 6l12 12 M18 6 6 18',
  check: 'M5 12l5 5 9-10',
  play: 'M8 5v14l11-7z',
  skip: 'M5 5l10 7-10 7z M19 5v14',
  undo: 'M9 5 4 10l5 5 M4 10h10a5 5 0 0 1 0 10h-3',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3.5 2',
  thumb: 'M4 11h3v9H4z M7 11l4-8c1.7 0 2.7 1.2 2.4 2.9L13 9h5.5c1.3 0 2.2 1.2 1.9 2.4l-1.6 7c-.2 1-1 1.6-2 1.6H7',
  star: 'M12 3l3 6 6 1-4.5 4.3 1 6.2L12 17.5 6.5 20.5l1-6.2L3 10l6-1z',
} as const;

export type GlyphName = keyof typeof PATHS;

export function Glyph({ name, size = 18, fill = false }: { readonly name: GlyphName; readonly size?: number; readonly fill?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
      className="glyph"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Logo() {
  return (
    <svg width="30" height="32" viewBox="0 0 30 32" aria-hidden className="logo">
      <path fill="currentColor" d="M2 3h6v5h4V3h6v5h4V3h6v9l-4 4v6H6v-6l-4-4ZM3 24h24v4H11l-6 4v-4H3Z" />
    </svg>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly look?: 'primary' | 'fill' | 'outline' | 'link' | 'quiet';
  readonly icon?: GlyphName;
  readonly iconEnd?: GlyphName;
  readonly busy?: boolean;
};

export function Btn({ look = 'fill', icon, iconEnd, busy = false, className = '', children, disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" className={`btn btn-${look} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="spinner" aria-hidden /> : icon ? <Glyph name={icon} size={17} /> : null}
      <span className="btn-text">{children}</span>
      {iconEnd && !busy ? <Glyph name={iconEnd} size={15} /> : null}
    </button>
  );
}

export function IconBtn({ icon, label, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { readonly icon: GlyphName; readonly label: string }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} data-tip={label} {...rest}>
      <Glyph name={icon} />
    </button>
  );
}

export type Tone = 'plain' | 'good' | 'bad' | 'warn';

export function Tag({ tone = 'plain', children }: { readonly tone?: Tone; readonly children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

export function Meter({ value, of, label }: { readonly value: number; readonly of: number; readonly label: string }) {
  const percent = of > 0 ? Math.min(100, (100 * value) / of) : 0;
  return (
    <div className="meter" role="img" aria-label={label}>
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}

/** One choice of a few, moved through with the arrow keys. */
export function Choice<T extends string | number>(props: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const at = props.options.findIndex((option) => option.value === props.value);
    const next = (at + step + props.options.length) % props.options.length;
    props.onChange(props.options[next]!.value);
    (event.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div className="choice" role="radiogroup" aria-label={props.label} onKeyDown={onKeyDown}>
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

export function Switch(props: { readonly label: string; readonly on: boolean; readonly onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="between setting">
      <label htmlFor={id}>{props.label}</label>
      <button id={id} type="button" role="switch" aria-checked={props.on} className="switch" onClick={() => props.onChange(!props.on)}>
        <i />
      </button>
    </div>
  );
}

/** A plain message where content would be: nothing yet, or something went wrong. */
export function Blank(props: { readonly title: string; readonly detail?: string | null; readonly action?: ReactNode; readonly alert?: boolean }) {
  return (
    <div className="blank" role={props.alert ? 'alert' : undefined}>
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
  readonly board: ReactNode;
  readonly below: ReactNode;
  readonly bar?: ReactNode;
  readonly dockLabel: string;
  readonly children: ReactNode;
}) {
  const at = useDesk();
  return (
    <div className="workspace" style={{ width: at.width, height: at.height }}>
      <section className="stage" style={{ width: at.stage }} aria-label="Board">
        <div className="frame" style={{ left: at.left, top: at.top, width: at.board }}>
          <div className="above">{props.above}</div>
          <div className="board-slot" style={{ height: at.board }}>
            {props.bar}
            {props.board}
          </div>
          <div className="below">{props.below}</div>
        </div>
      </section>
      <section className="dock" style={{ left: at.stage + at.pad, width: at.dock }} aria-label={props.dockLabel}>
        {props.children}
      </section>
    </div>
  );
}

export function DockHead({ title, children }: { readonly title: string; readonly children?: ReactNode }) {
  return (
    <div className="dock-head">
      <h1 tabIndex={-1}>{title}</h1>
      <div className="row">{children}</div>
    </div>
  );
}

export function PageHead(props: { readonly title: string; readonly detail: ReactNode; readonly children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1 tabIndex={-1}>{props.title}</h1>
        <p>{props.detail}</p>
      </div>
      <div className="row">{props.children}</div>
    </div>
  );
}

export function Turn({ fen }: { readonly fen: string }) {
  const black = fen.split(' ')[1] === 'b';
  return (
    <span className="turn">
      <i className={`stone${black ? ' stone-black' : ''}`} />
      {black ? 'Black' : 'White'} to move
    </span>
  );
}
