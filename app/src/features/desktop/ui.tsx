// Small shared parts of the desktop screens, in plain DOM styled by desktop.css.
import { createContext, use, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react';

import { Mark } from './Brand';
import type { DeskLayout } from './geometry';
import { GradeMark } from './GradeMark';
import { Icon, type IconName } from './Icon';
import { gradeName, type Grade } from './reviewModel';

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  /** One primary to a screen, an outline for the next most useful, and words alone for the rest. */
  readonly look?: 'primary' | 'outline' | 'plain';
  readonly icon?: IconName;
  readonly busy?: boolean;
  /** Says more than the label does, after a short wait. */
  readonly tip?: string;
  /** The key that does the same. */
  readonly hotkey?: string;
  readonly ref?: Ref<HTMLButtonElement>;
};

export function Btn({ look = 'plain', icon, busy = false, tip, hotkey, className = '', children, disabled, ...rest }: ButtonProps) {
  const shown = busy ? 'loader-circle' : icon;
  return (
    <button
      type="button"
      className={`btn ${look} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-description={tip}
      data-tip={tip}
      data-key={hotkey}
      {...rest}
    >
      {shown ? <Icon name={shown} className={busy ? 'spinner' : ''} /> : null}
      <span className="btn-text">{children}</span>
    </button>
  );
}

/** A button that is only an icon. It keeps the focus when it has nothing more to do, so the keyboard is not lost at the last move. */
export function IconBtn(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly hotkey?: string;
  readonly look?: 'primary' | 'plain';
  readonly disabled?: boolean;
  readonly className?: string;
  readonly onClick: () => void;
}) {
  const { label, disabled = false } = props;
  return (
    <button
      type="button"
      className={`btn square ${props.look ?? 'plain'} ${props.className ?? ''}`}
      aria-label={label}
      data-tip={label}
      data-key={props.hotkey}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  );
}

export function Meter({ value, of, label }: { readonly value: number; readonly of: number; readonly label: string }) {
  const percent = of > 0 ? Math.min(100, (100 * value) / of) : 0;
  return (
    <div className="meter" role="img" aria-label={label}>
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}

/** Work under way with no telling how far it is. */
export const Busy = () => <span className="meter meter-busy" />;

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
      className="tray"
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

export interface MenuItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly icon?: IconName;
  /** The one that is set now. */
  readonly on?: boolean;
  readonly run: () => void;
}

const MENU_WIDTH = 228;

/** A button that opens a short list. The browser closes it on Escape or a press outside, and puts the focus back. */
export function MenuBtn({ title, items, icon, label, className = '', children }: {
  readonly title: string;
  readonly items: readonly MenuItem[];
  readonly icon?: IconName;
  /** Names the button when it shows only an icon or a value. */
  readonly label?: string;
  readonly className?: string;
  readonly children?: ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({});
  const onKeyDown = (event: KeyboardEvent) => {
    const rows = [...menu.current!.querySelectorAll('button')];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    rows[(to + rows.length) % rows.length]?.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`btn plain ${children ? '' : 'square'} ${className}`}
        popoverTarget={id}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        data-tip={open ? undefined : label}
      >
        {icon ? <Icon name={icon} /> : null}
        {children ? <span className="btn-text">{children}</span> : null}
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="menu"
        role="menu"
        aria-label={title}
        style={place}
        onKeyDown={onKeyDown}
        onBeforeToggle={(event) => {
          if (event.newState !== 'open') return;
          const box = button.current!.getBoundingClientRect();
          const left = Math.max(8, Math.min(window.innerWidth - MENU_WIDTH - 8, box.left + box.width / 2 - MENU_WIDTH / 2));
          // It opens towards the longer side of the window.
          setPlace(box.top > window.innerHeight / 2 ? { left, bottom: window.innerHeight - box.top + 7 } : { left, top: box.bottom + 7 });
        }}
        onToggle={(event) => {
          setOpen(event.newState === 'open');
          if (event.newState === 'open') (menu.current!.querySelector<HTMLElement>('[aria-checked=true]') ?? menu.current!.querySelector('button'))?.focus();
        }}
      >
        <small>{title}</small>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role={item.on === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.on}
            tabIndex={-1}
            onClick={() => {
              menu.current!.hidePopover();
              item.run();
            }}
          >
            {item.icon ? <Icon name={item.icon} /> : null}
            <span className="grow">{item.label}</span>
            {item.on ? <Icon name="check" /> : null}
          </button>
        ))}
      </div>
    </>
  );
}

/** A plain message where content would be: nothing yet, or something went wrong. */
export function Blank(props: { readonly title: string; readonly detail?: string | null; readonly action?: ReactNode; readonly alert?: boolean }) {
  return (
    <div className="empty" role={props.alert ? 'alert' : undefined}>
      {props.alert ? <Icon name="circle-alert" className="error-text" /> : <Mark />}
      <h2>{props.title}</h2>
      {props.detail ? <p>{props.detail}</p> : null}
      {props.action ? <div className="row">{props.action}</div> : null}
    </div>
  );
}

/** A line about what is around it. */
export function Notice({ tone = 'plain', action, children }: { readonly tone?: 'plain' | 'error'; readonly action?: ReactNode; readonly children: ReactNode }) {
  return (
    <div className={`notice row ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {tone === 'error' ? <Icon name="circle-alert" /> : null}
      <div className="grow">{children}</div>
      {action}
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
    <div className="work" style={{ height: at.height }}>
      <section className="stage" aria-label="Board">
        <div className="stage-inner" style={{ left: at.left, top: at.top, width: at.board }}>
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
    <header className="header">
      {props.level === 2 ? <h2>{props.title}</h2> : <h1 ref={title} tabIndex={-1}>{props.title}</h1>}
      {props.children}
    </header>
  );
}

const SETTLE_MS = 300;

/** The buttons at the foot of the dock. Give each set of them its own `key`: one that has just taken another's place
    ignores presses for a moment, because the second half of a double click was meant for the button before. */
export function Foot({ children }: { readonly children: ReactNode }) {
  const since = useRef(0);
  useLayoutEffect(() => {
    since.current = performance.now();
  }, []);
  return (
    <footer
      className="foot"
      onClickCapture={(event) => {
        if (performance.now() - since.current < SETTLE_MS) event.stopPropagation();
      }}
    >
      {children}
    </footer>
  );
}

export const Stone = ({ color }: { readonly color: 'white' | 'black' }) => <i className={`stone ${color}`} />;

export function Turn({ fen }: { readonly fen: string }) {
  const black = fen.split(' ')[1] === 'b';
  return (
    <>
      <Stone color={black ? 'black' : 'white'} />
      <b className="nowrap">{black ? 'Black' : 'White'} to move</b>
    </>
  );
}

/** What is said about the board: a short heading, with a move's grade and score when it is about one. */
export function Say(props: {
  readonly title: string;
  readonly grade?: Grade | null;
  /** Names the grade after the title, for a title that is only the move. */
  readonly named?: boolean;
  readonly score?: string | null;
  /** A plain prompt rather than a verdict, so the title is no larger than the words. */
  readonly quiet?: boolean;
  /** Keeps what is under it in place from a short note to a long one. */
  readonly steady?: boolean;
  readonly children?: ReactNode;
}) {
  const { grade } = props;
  return (
    <div className={`say${props.steady ? ' steady' : ''}${props.quiet ? ' quiet' : ''}`} role="status">
      <div className={`row ${grade ?? ''}`}>
        {grade ? <GradeMark grade={grade} /> : null}
        <h2>{props.title}</h2>
        {grade && props.named ? <span className="grade-name">{gradeName(grade)}</span> : null}
        {props.score ? <span className="push">{props.score}</span> : null}
      </div>
      {props.children}
    </div>
  );
}

const NUMBERED = /(\d+\.(?:\.\.)?(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?)/;

/** A sentence from the engine, with the numbered moves in it standing out. */
export const Moves = ({ children }: { readonly children: string | null | undefined }) => (
  <>{(children ?? '').split(NUMBERED).map((part, index) => (index % 2 === 1 ? <strong key={index} className="nowrap">{part}</strong> : part))}</>
);

/** The rest of the way through a set of facts: small grey words with room between them. */
export const Bits = ({ children, className = '' }: { readonly children: ReactNode; readonly className?: string }) => <small className={`bits ${className}`}>{children}</small>;
