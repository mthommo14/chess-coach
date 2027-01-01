// The small shared parts of the web app, in plain DOM. styles/parts.css draws them.
import { Fragment, useEffect, useId, useImperativeHandle, useRef, useState, type ButtonHTMLAttributes, type FocusEvent, type InputHTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref, type RefObject } from 'react';
import { flushSync } from 'react-dom';

import { useServer } from '@/api/server';

import { Icon, type IconName } from './Icon';
import { SmallBoard } from './Mini';
import { layOver } from './over';
import type { ThreadColor } from './threads';

export { Sign } from './Brand';
export { Mini, SmallBoard } from './Mini';
export { Figurine, Notation, San } from './San';

// ---------- buttons ----------

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  /** `ink` is the one thing to do here, one on a sheet. `quiet` stands beside it, `bare` is the way out, and `pen` is something to say or to open. */
  readonly look?: 'ink' | 'quiet' | 'bare' | 'pen';
  /** As high as an icon's button, where it stands beside one or in a line. */
  readonly low?: boolean;
  readonly icon?: IconName;
  /** It keeps its width, shows three dots and takes no press. It keeps the focus too, as one that is `aria-disabled` does. */
  readonly busy?: boolean;
  /** The key that does the same, shown in the button. */
  readonly hotkey?: string;
  readonly ref?: Ref<HTMLButtonElement>;
};

export function Btn({ look = 'bare', low = false, icon, busy = false, hotkey, className = '', children, onClick, 'aria-disabled': still, ...rest }: ButtonProps) {
  const off = busy || still === true;
  // A form would be sent again, and a menu would open.
  const press = off ? (event: MouseEvent) => event.preventDefault() : onClick;
  return (
    <button type="button" className={`btn ${look}${low ? ' low' : ''} ${className}`} aria-disabled={off || undefined} aria-busy={busy || undefined} onClick={press} {...rest}>
      {busy && !icon ? <Dots /> : null}
      {icon ? busy ? <span className="in-place"><Dots /></span> : <Icon name={icon} /> : null}
      <span>{children}</span>
      {hotkey ? <kbd aria-hidden>{hotkey}</kbd> : null}
    </button>
  );
}

/** Something is going on. */
export const Dots = () => (
  <span className="dots" aria-hidden>
    <i />
    <i />
    <i />
  </span>
);

/** A button that is only an icon. It keeps the focus when it has nothing more to do, so the keyboard is not lost at the last move. */
export function IconBtn(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly hotkey?: string;
  readonly disabled?: boolean;
  /** 18 unless it says otherwise; 20 for the two steps, 16 beside tabs. */
  readonly size?: 16 | 18 | 20;
  /** What it opens is open. */
  readonly on?: boolean;
  /** The round one in ink: play and pause. */
  readonly main?: boolean;
  /** The id of what it is about, where several have the same label. */
  readonly about?: string;
  readonly className?: string;
  readonly onClick: () => void;
}) {
  const { label, disabled = false, on, main = false } = props;
  return (
    <button
      type="button"
      className={`ib${main ? ' main' : ''}${on ? ' on' : ''} ${props.className ?? ''}`}
      aria-label={label}
      aria-describedby={props.about}
      aria-pressed={on}
      data-tip={label}
      data-key={props.hotkey}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : props.onClick}
    >
      <Icon name={props.icon} size={props.size ?? 18} />
    </button>
  );
}

/** What a press does. One that opens a menu names it in `opens`: the browser opens it, and a second press closes it. */
export interface Press {
  readonly opens?: string;
  readonly run: (at: Element) => void;
}

export const pressed = ({ opens, run }: Press) => ({
  popoverTarget: opens,
  'aria-haspopup': opens ? ('menu' as const) : undefined,
  onClick: (event: { readonly currentTarget: Element }) => run(event.currentTarget),
});

/**
 * For "Show all", which goes with its press: `show` brings the rest. Whoever pressed it with a key goes on at the first row
 * that was not there. A screen reader presses like a key.
 */
export const showing = (show: () => void) => ({ currentTarget, detail }: MouseEvent<HTMLElement>) => {
  const around = currentTarget.parentElement!.closest<HTMLElement>('.section, .at-hand');
  const rows = () => [...(around?.querySelectorAll<HTMLElement>('[data-stop]') ?? [])];
  const before = new Set(rows());
  flushSync(show);
  if (detail === 0) rows().find((one) => !before.has(one))?.focus();
};

// ---------- the keyboard in a list ----------

/**
 * Makes a list one stop of the Tab key, with the arrow keys inside. Spread `list` on the element around it and
 * `stop(index)` on each thing to press. `start` is where the Tab key comes in until the focus has been somewhere.
 */
export function useStops(count: number, start = 0) {
  const [last, setLast] = useState<number | null>(null);
  const at = Math.min(last ?? Math.max(start, 0), count - 1);
  const indexOf = (target: EventTarget) => Number((target as Element).closest<HTMLElement>('[data-stop]')?.dataset.stop ?? -1);
  return {
    list: {
      onFocus: (event: FocusEvent<HTMLElement>) => {
        const index = indexOf(event.target);
        if (index >= 0) setLast(index);
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        // The Tab key comes back to where the list says it is, not to where the arrows went.
        if (!event.currentTarget.contains(event.relatedTarget)) setLast(null);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        const from = indexOf(event.target);
        if (from < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
        const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-stop]')];
        const to = stopAfter(event.key, stops.indexOf(stops.find((one) => one.dataset.stop === String(from))!), stops.map((one) => one.getBoundingClientRect()));
        if (to === null) return;
        event.preventDefault();
        event.stopPropagation();
        stops[to]!.focus();
      },
    },
    stop: (index: number) => ({ 'data-stop': index, tabIndex: index === at ? 0 : -1 }),
  };
}

/** Where a key leads among boxes that stand under or beside one another; null when the key is not for the list. */
export function stopAfter(key: string, from: number, boxes: readonly { readonly left: number; readonly top: number }[]): number | null {
  if (key === 'Home') return 0;
  if (key === 'End') return boxes.length - 1;
  if (key === 'ArrowLeft' || key === 'ArrowRight') return Math.min(boxes.length - 1, Math.max(0, from + (key === 'ArrowRight' ? 1 : -1)));
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  const here = boxes[from]!;
  const down = key === 'ArrowDown';
  // The nearest line in that direction, and in it the one straight above or below.
  const beyond = boxes.map(({ left, top }, index) => ({ left, top, index })).filter((box) => (down ? box.top > here.top + 4 : box.top < here.top - 4));
  if (beyond.length === 0) return from;
  const top = down ? Math.min(...beyond.map((box) => box.top)) : Math.max(...beyond.map((box) => box.top));
  const line = beyond.filter((box) => Math.abs(box.top - top) <= 4);
  return line.reduce((best, box) => (Math.abs(box.left - here.left) < Math.abs(best.left - here.left) ? box : best)).index;
}

/** The arrow keys of a group of choices: they pick the next one and move the focus to it. */
export function pickByKey(event: KeyboardEvent<HTMLElement>, at: number, count: number, pick: (index: number) => void, across = 1) {
  const step = { ArrowRight: 1, ArrowDown: across, ArrowLeft: -1, ArrowUp: -across }[event.key];
  if (step === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  const next = at === -1 ? 0 : (at + step + count) % count;
  pick(next);
  const chosen = event.currentTarget.children[next] as HTMLElement;
  // A choice that has a field of its own is a button beside it.
  (chosen.querySelector<HTMLElement>(':scope > [role=radio]') ?? chosen).focus();
}

// ---------- choosing and typing ----------

/** One choice of a few that are all in sight, moved through with the arrow keys. */
export function Segment<T extends string | number>(props: {
  readonly label: string;
  readonly value: T | null;
  readonly options: readonly { readonly value: T; readonly label: ReactNode }[];
  readonly onChange: (value: T) => void;
}) {
  const at = props.options.findIndex((option) => option.value === props.value);
  return (
    <div className="seg" role="radiogroup" aria-label={props.label} onKeyDown={(event) => pickByKey(event, at, props.options.length, (index) => props.onChange(props.options[index]!.value))}>
      {props.options.map((option, index) => {
        const on = index === at;
        return (
          <button key={String(option.value)} type="button" role="radio" aria-checked={on} tabIndex={on || (at === -1 && index === 0) ? 0 : -1} onClick={() => props.onChange(option.value)}>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** On or off. What it switches stands beside it, and `label` says it to a screen reader. */
export const Toggle = ({ label, on, onChange, disabled }: { readonly label: string; readonly on: boolean; readonly onChange: (on: boolean) => void; readonly disabled?: boolean }) => (
  <button type="button" className="toggle" role="switch" aria-label={label} aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} />
);

/** A line to type in, in a box of its own, with its button inside at the right. */
export function Field({ label, bare = false, hint, problem, action, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  readonly label: string;
  /** The words around it say what it is for, so the label is only for a screen reader. */
  readonly bare?: boolean;
  readonly hint?: ReactNode;
  readonly problem?: string | null;
  readonly action?: ReactNode;
  readonly ref?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const about = problem || hint ? `${id}-about` : undefined;
  return (
    <div className="entry">
      <label htmlFor={id} className={bare ? 'sr-only' : undefined}>{label}</label>
      <div className="box">
        <input type="text" autoComplete="off" spellCheck={false} {...rest} id={id} aria-describedby={about} aria-invalid={problem ? true : undefined} />
        {action}
      </div>
      {problem ? <p id={about} className="problem" role="alert">{problem}</p> : hint ? <small id={about}>{hint}</small> : null}
    </div>
  );
}

/** The browser's own list of choices. */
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

// ---------- menus ----------

export interface MenuItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly icon?: IconName;
  /** The one that is set now. */
  readonly on?: boolean;
  /** Said after the label, in grey. */
  readonly more?: string;
  /** The key that does the same. */
  readonly hotkey?: string;
  /** A heading over it, where another group of choices begins. */
  readonly head?: string;
  readonly run: () => void;
}

export interface MenuHandle {
  /** Opens it beside a thing of the page, or where the pointer is. */
  readonly open: (at: Element | { readonly x: number; readonly y: number }) => void;
}

interface MenuProps {
  readonly title: string;
  readonly items: readonly MenuItem[];
  /** Without a heading over the list. */
  readonly bare?: boolean;
  /** It begins where the words of its button begin, wherever that is in the window. */
  readonly start?: boolean;
}

type Spot = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/** A short list over the page. The browser closes it on Escape, Back or a press outside, and puts the focus back. Tab goes on from there. */
export function MenuList({ title, items, bare = false, start = false, id, spot, listRef, onOpen }: MenuProps & {
  readonly id: string;
  /** What it stands beside. */
  readonly spot: () => Spot;
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly onOpen?: (open: boolean) => void;
}) {
  const [place, setPlace] = useState({});
  const lift = useRef<() => void>(undefined);
  useEffect(() => () => lift.current?.(), []);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Tab') return listRef.current!.hidePopover();
    // Held down, the press that has opened it would choose the first line.
    if (event.repeat && event.key === 'Enter') return event.preventDefault();
    const rows = [...listRef.current!.querySelectorAll('button')];
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    // With no line chosen yet, up is to the last one.
    const to = { ArrowDown: at + 1, ArrowUp: Math.max(at, 0) - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    rows[(to + rows.length) % rows.length]?.focus();
  };
  return (
    <div
      ref={listRef}
      id={id}
      popover="auto"
      tabIndex={-1}
      className="menu"
      data-ground="ebony"
      role="menu"
      aria-label={title}
      style={place}
      onKeyDown={onKeyDown}
      onBeforeToggle={(event) => {
        if (event.newState !== 'open') return lift.current?.();
        const lower = layOver(() => listRef.current?.hidePopover());
        // A finger that scrolls the page or pulls the coach's sheet is no press outside to the browser, and the menu stayed
        // where it was, over what went by.
        const onMove = ({ target }: TouchEvent) => {
          if (!listRef.current?.contains(target as Node)) listRef.current?.hidePopover();
        };
        document.addEventListener('touchmove', onMove, { capture: true, passive: true });
        lift.current = () => {
          lower();
          document.removeEventListener('touchmove', onMove, true);
        };
        const box = spot();
        const { innerWidth: width, innerHeight: height } = window;
        const fromRight = !start && (box.left + box.right) / 2 > width / 2;
        const across = fromRight ? { right: Math.max(8, width - box.right) } : { left: Math.max(8, box.left) };
        // It opens towards the longer side of the window.
        const down = height - box.bottom >= box.top;
        const room = (down ? height - box.bottom : box.top) - 14;
        setPlace({ ...across, ...(down ? { top: box.bottom + 6 } : { bottom: height - box.top + 6 }), maxHeight: room, '--from': `${down ? 'top' : 'bottom'} ${fromRight ? 'right' : 'left'}` });
      }}
      onToggle={(event) => {
        const open = event.newState === 'open';
        onOpen?.(open);
        if (!open) return;
        const [list, first] = [listRef.current!, listRef.current!.querySelector<HTMLElement>('[aria-checked=true]') ?? listRef.current!.querySelector('button')];
        first?.focus();
        // Whoever opened it with a press has chosen nothing yet. The arrow keys go on from here all the same.
        if (first && !first.matches(':focus-visible')) list.focus();
      }}
    >
      {bare ? null : <small>{title}</small>}
      {items.map((item) => (
        <Fragment key={item.id}>
          {item.head ? <small>{item.head}</small> : null}
          <button
            type="button"
            role={item.on === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.on}
            tabIndex={-1}
            onPointerMove={(event) => {
              if (document.activeElement !== event.currentTarget) event.currentTarget.focus({ preventScroll: true });
            }}
            onClick={() => {
              listRef.current!.hidePopover();
              item.run();
            }}
          >
            {item.icon ? <Icon name={item.icon} /> : null}
            <span className="grow clip">{item.label}</span>
            {item.more ? <small>{item.more}</small> : null}
            {item.hotkey ? <kbd>{item.hotkey}</kbd> : null}
            {item.on ? <Icon name="check" /> : null}
          </button>
        </Fragment>
      ))}
    </div>
  );
}

/** A button that opens a menu. */
export function MenuBtn(props: MenuProps & {
  /** Names the button when what it shows does not. */
  readonly label?: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={button} type="button" className={props.className} popoverTarget={id} aria-haspopup="menu" aria-expanded={open} aria-label={props.label} data-tip={open ? undefined : props.label}>
        {props.children}
      </button>
      <MenuList title={props.title} items={props.items} bare={props.bare} start={props.start} id={id} listRef={list} spot={() => button.current!.getBoundingClientRect()} onOpen={setOpen} />
    </>
  );
}

/** A menu that something else opens through `handle`: the right button, the menu key, a second press on a tab. `onOpen` hears of it, and of the end. */
export function Menu({ handle, ...rest }: MenuProps & { readonly handle: Ref<MenuHandle>; readonly onOpen?: (open: boolean) => void }) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const spot = useRef<Spot>({ left: 0, right: 0, top: 0, bottom: 0 });
  useImperativeHandle(handle, () => ({
    open: (at) => {
      spot.current = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
      list.current?.showPopover();
    },
  }));
  return <MenuList {...rest} id={id} listRef={list} spot={() => spot.current} />;
}

// ---------- rows ----------

export interface RowProps {
  /** The position it is about, as a small board at the left. */
  readonly fen?: string | null;
  readonly flip?: boolean;
  /** The wood of the thread that is about it. Without one it has the wood of the page. */
  readonly color?: ThreadColor | null;
  readonly title: ReactNode;
  readonly detail?: ReactNode;
  /** A fact at the right. */
  readonly end?: ReactNode;
  /** Names it when its words do not say enough. */
  readonly label?: string;
  /** The one that is on the board, or open. */
  readonly current?: boolean;
  /** What it opens, under the name that `readAhead` in drive/data.ts knows: it is read a moment before the press. */
  readonly ahead?: string;
  /** The menu that a press opens. */
  readonly opens?: string;
  readonly onClick: Press['run'];
}

/** Something in a list that opens. */
export function Row({ stop, ...props }: RowProps & { readonly stop?: { readonly 'data-stop': number; readonly tabIndex: number } }) {
  return (
    <button type="button" className={`row${props.current ? ' on' : ''}`} data-thread={props.color ?? undefined} data-ahead={props.ahead} aria-label={props.label} aria-current={props.current || undefined} {...pressed({ opens: props.opens, run: props.onClick })} {...stop}>
      {props.fen ? <SmallBoard size={40} fen={props.fen} flip={props.flip} /> : null}
      <span className="grow">
        <b className="clip">{props.title}</b>
        {props.detail ? <small className="clip">{props.detail}</small> : null}
      </span>
      {props.end !== undefined && props.end !== null ? <span className="end">{props.end}</span> : null}
    </button>
  );
}

/** A square of a side's colour. `named` where no word beside it says which side it is. */
export const SideSquare = ({ color, named = false }: { readonly color: 'white' | 'black'; readonly named?: boolean }) => (
  <i className={`square-of ${color}`} {...(named ? { role: 'img', 'aria-label': color === 'white' ? 'White' : 'Black' } : { 'aria-hidden': true })} />
);

// ---------- nothing there, loading, or gone wrong ----------

/** What stands where nothing is yet: what is so, and a way on. */
export function Blank(props: { readonly title: string; readonly detail?: ReactNode; readonly action?: ReactNode; readonly alert?: boolean }) {
  return (
    <div className="blank" role={props.alert ? 'alert' : undefined}>
      <b>{props.title}</b>
      {props.detail ? <p>{props.detail}</p> : null}
      {props.action ? <div className="acts">{props.action}</div> : null}
    </div>
  );
}

/** A line about what is around it. `error` is read out at once. */
export function Notice({ tone = 'plain', action, aloud, children }: {
  readonly tone?: 'plain' | 'error';
  readonly action?: ReactNode;
  /** What is read out in its place, for a line that counts: each number would be read. */
  readonly aloud?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="notice" role={aloud !== undefined ? undefined : tone === 'error' ? 'alert' : 'status'}>
      <div className="grow">{children}</div>
      {aloud === undefined ? null : <span className="sr-only" role="status">{aloud}</span>}
      {action}
    </div>
  );
}

/** Something could not be read. The words are the server's, and while there is no server it is read again without a press. */
export function Failed({ children, onRetry }: { readonly children: ReactNode; readonly onRetry: () => void }) {
  const { away } = useServer();
  if (away) return <Notice>This comes by itself as soon as ChessBrain answers again.</Notice>;
  return (
    <Notice tone="error" action={<Btn look="quiet" onClick={onRetry}>Try again</Btn>}>
      {children}
    </Notice>
  );
}

/** The shape of what is still loading: `rows` of a list, or `lines` of words. When it shows itself is in styles/parts.css. */
export function Skeleton({ rows, lines = 3, label }: { readonly rows?: number; readonly lines?: number; readonly label: string }) {
  return (
    <div className={`skeleton${rows ? ' of-rows' : ''}`} role="status" aria-label={label}>
      {Array.from({ length: rows ?? lines }, (_, index) => (
        <i key={index}>{rows ? <><u /><u /><u /></> : null}</i>
      ))}
    </div>
  );
}
