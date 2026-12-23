// Small shared parts of the web app, in plain DOM styled by desktop.css and styles/parts.css.
import { useId, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react';

import { Mark } from './Brand';
import { Icon, type IconName } from './Icon';

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  /** One primary to a pane, an outline for the next most useful, and words alone for the rest. */
  readonly look?: 'primary' | 'outline' | 'plain';
  readonly icon?: IconName;
  readonly busy?: boolean;
  /** The key that does the same. */
  readonly hotkey?: string;
  readonly ref?: Ref<HTMLButtonElement>;
};

export function Btn({ look = 'plain', icon, busy = false, hotkey, className = '', children, disabled, ...rest }: ButtonProps) {
  const shown = busy ? 'loader-circle' : icon;
  return (
    <button type="button" className={`btn ${look} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} data-key={hotkey} {...rest}>
      {shown ? <Icon name={shown} className={busy ? 'spinner' : ''} /> : null}
      <span>{children}</span>
    </button>
  );
}

/** A button that is only an icon. It keeps the focus when it has nothing more to do, so the keyboard is not lost at the last move. */
export function IconBtn(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly hotkey?: string;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly onClick: () => void;
}) {
  const { label, disabled = false } = props;
  return (
    <button
      type="button"
      className={`icon-btn ${props.className ?? ''}`}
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

/** The arrow keys of a group of choices: they pick the next one and move the focus to it. */
export function pickByKey(event: KeyboardEvent<HTMLElement>, at: number, count: number, pick: (index: number) => void, across = 1) {
  const step = { ArrowRight: 1, ArrowDown: across, ArrowLeft: -1, ArrowUp: -across }[event.key];
  if (step === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  const next = at === -1 ? 0 : (at + step + count) % count;
  pick(next);
  (event.currentTarget.children[next] as HTMLElement).focus();
}

/** One choice of a few, moved through with the arrow keys. */
export function Seg<T extends string | number>(props: {
  readonly label: string;
  readonly value: T | null;
  readonly options: readonly { readonly value: T; readonly label: ReactNode }[];
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
}) {
  const at = props.options.findIndex((option) => option.value === props.value);
  return (
    <div className="seg" role="radiogroup" aria-label={props.label} onKeyDown={(event) => pickByKey(event, at, props.options.length, (index) => props.onChange(props.options[index]!.value))}>
      {props.options.map((option, index) => {
        const on = index === at;
        return (
          <button key={String(option.value)} type="button" role="radio" aria-checked={on} tabIndex={on || (at === -1 && index === 0) ? 0 : -1} disabled={props.disabled} onClick={() => props.onChange(option.value)}>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle(props: { readonly label: string; readonly on: boolean; readonly onChange: (on: boolean) => void }) {
  return (
    <div className="switchrow">
      <span aria-hidden>{props.label}</span>
      <button type="button" className="toggle" role="switch" aria-checked={props.on} aria-label={props.label} onClick={() => props.onChange(!props.on)} />
    </div>
  );
}

/** The browser's own list of choices, in the workspace's box. */
export function Select(props: { readonly id?: string; readonly label?: string; readonly value: string; readonly onChange: (value: string) => void; readonly children: ReactNode }) {
  return (
    <div className="select">
      <select id={props.id} aria-label={props.label} value={props.value} onChange={(event) => props.onChange(event.target.value)}>
        {props.children}
      </select>
      <Icon name="chevron-down" />
    </div>
  );
}

export interface MenuItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly icon?: IconName;
  /** The one that is set now. */
  readonly on?: boolean;
  /** Said after the label, in grey. */
  readonly more?: string;
  readonly run: () => void;
}

const MENU_WIDTH = 225;

/** A button that opens a short list. The browser closes it on Escape or a press outside, and puts the focus back. */
export function MenuBtn(props: {
  readonly title: string;
  readonly items: readonly MenuItem[];
  /** Names the button when what it shows does not. */
  readonly label?: string;
  readonly className?: string;
  /** Without a heading over the list. */
  readonly bare?: boolean;
  readonly children: ReactNode;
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
    event.stopPropagation();
    rows[(to + rows.length) % rows.length]?.focus();
  };
  return (
    <>
      <button ref={button} type="button" className={props.className} popoverTarget={id} aria-haspopup="menu" aria-expanded={open} aria-label={props.label} data-tip={open ? undefined : props.label}>
        {props.children}
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="menu"
        role="menu"
        aria-label={props.title}
        style={place}
        onKeyDown={onKeyDown}
        onBeforeToggle={(event) => {
          if (event.newState !== 'open') return;
          const box = button.current!.getBoundingClientRect();
          const left = Math.max(8, Math.min(window.innerWidth - MENU_WIDTH - 8, box.right > window.innerWidth / 2 ? box.right - MENU_WIDTH : box.left));
          // It opens towards the longer side of the window.
          setPlace(box.top > window.innerHeight / 2 ? { left, bottom: window.innerHeight - box.top + 7 } : { left, top: box.bottom + 7 });
        }}
        onToggle={(event) => {
          setOpen(event.newState === 'open');
          if (event.newState === 'open') (menu.current!.querySelector<HTMLElement>('[aria-checked=true]') ?? menu.current!.querySelector('button'))?.focus();
        }}
      >
        {props.bare ? null : <small>{props.title}</small>}
        {props.items.map((item) => (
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
            <span className="grow clip">{item.label}</span>
            {item.more ? <small>{item.more}</small> : null}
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
      {props.alert ? <Icon name="circle-alert" className="bad" /> : <Mark />}
      <h2>{props.title}</h2>
      {props.detail ? <p>{props.detail}</p> : null}
      {props.action ? <div className="actions">{props.action}</div> : null}
    </div>
  );
}

/** A line about what is around it. */
export function Notice({ tone = 'plain', action, children }: { readonly tone?: 'plain' | 'error'; readonly action?: ReactNode; readonly children: ReactNode }) {
  return (
    <div className={`notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {tone === 'error' ? <Icon name="circle-alert" /> : null}
      <div className="grow">{children}</div>
      {action}
    </div>
  );
}

/** Something could not be read. */
export const Failed = ({ children, onRetry }: { readonly children: ReactNode; readonly onRetry: () => void }) => (
  <Notice tone="error" action={<Btn look="outline" onClick={onRetry}>Retry</Btn>}>
    {children}
  </Notice>
);

/** Grey bars in the shape of what is still loading. */
export function Skeleton({ lines = 3, label }: { readonly lines?: number; readonly label: string }) {
  return (
    <div className="skeleton" role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, index) => (
        <i key={index} />
      ))}
    </div>
  );
}

/** A square of a side's colour. */
export const Side = ({ color }: { readonly color: 'white' | 'black' }) => <i className={`side ${color}`} aria-hidden />;

/** A row of a list that opens something. */
export function Row(props: { readonly icon: IconName; readonly tone?: 'good' | 'bad' | 'muted'; readonly title: ReactNode; readonly extra?: ReactNode; readonly label?: string; readonly current?: boolean; readonly onClick: () => void }) {
  return (
    <button type="button" className="row" aria-label={props.label} aria-current={props.current || undefined} title={props.label} onClick={props.onClick}>
      <Icon name={props.icon} className={props.tone} />
      <span className="clip">{props.title}</span>
      {props.extra ? <small>{props.extra}</small> : null}
      <Icon name="chevron-right" />
    </button>
  );
}
