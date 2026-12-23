// What a phone has at its top instead of the threads: a menu, the thread on show, and its moves.
import { useEffect, useEffectEvent, useRef, type PointerEvent, type ReactNode } from 'react';

import { Icon, type IconName } from '../Icon';
import { Mini } from '../Mini';
import { layOver } from '../over';
import type { ThreadColor } from '../threads';
import { IconBtn } from '../ui';

export interface BarProps {
  /** The thread on show; null on a page of the library, which has only its title. */
  readonly thread: { readonly fen: string; readonly flip: boolean; readonly color: ThreadColor } | null;
  readonly title: string;
  /** The sign of the page of the library, as it has it in the list. */
  readonly icon?: IconName;
  readonly onMenu: () => void;
  /** The moves in place of the talk. Left out where there are none. */
  readonly moves?: { readonly on: boolean; readonly onToggle: () => void };
  /** On a phone that lies on its side the controls stand here, in place of the title or under it. */
  readonly controls?: ReactNode;
}

export function Bar({ thread, title, icon, onMenu, moves, controls }: BarProps) {
  return (
    <header className="phonebar">
      <IconBtn icon="menu" label="Threads and library" onClick={onMenu} />
      <button type="button" className="which" aria-label={`${title}. Threads and library`} onClick={onMenu}>
        {thread ? (
          <span data-thread={thread.color}>
            <Mini fen={thread.fen} flip={thread.flip} size={24} />
          </span>
        ) : icon ? (
          <Icon name={icon} />
        ) : null}
        <b className="clip">{title}</b>
        <Icon name="chevron-down" />
      </button>
      {controls}
      {moves ? <IconBtn icon="list" label="Moves" on={moves.on} onClick={moves.onToggle} /> : <span className="ib" aria-hidden />}
    </header>
  );
}

/** How far to the left it has to be pulled to close, as a share of its width, and how fast is far enough too. */
const FAR = 0.35;
const FAST = 0.5;

/** The threads and the library over the page, from the left. Mounted while it is open; Escape, a press beside it, a swipe and the browser's Back close it. */
export function Drawer({ children, onClose }: { readonly children: ReactNode; readonly onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  /** It no longer lies over the page as soon as it begins to slide away. */
  const lift = useRef<() => void>(undefined);
  const pull = useRef<{ readonly id: number; readonly x: number; readonly y: number; at: number; time: number; speed: number; going: boolean } | null>(null);
  const close = () => {
    const box = dialog.current;
    if (!box || box.dataset.leaving !== undefined) return;
    lift.current?.();
    // It slides away first. Where nothing may move, the time of the slide is one millisecond.
    box.dataset.leaving = '';
    box.style.removeProperty('--pull');
    void Promise.allSettled(box.getAnimations({ subtree: true }).map((one) => one.finished)).then(() => box.close());
  };
  const onBack = useEffectEvent(close);
  useEffect(() => {
    dialog.current?.showModal();
    // The drawer itself has the focus at first, so that no button in it looks chosen.
    dialog.current?.focus();
    lift.current = layOver(() => onBack());
    return () => lift.current?.();
  }, []);
  const onPointerDown = (event: PointerEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) close();
    else pull.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.clientX, time: event.timeStamp, speed: 0, going: false };
  };
  const onPointerMove = (event: PointerEvent<HTMLDialogElement>) => {
    const now = pull.current;
    if (!now || now.id !== event.pointerId || event.pointerType === 'mouse') return;
    const x = event.clientX - now.x;
    if (!now.going) {
      if (Math.abs(x) < 8 || Math.abs(x) < Math.abs(event.clientY - now.y)) return;
      now.going = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.pulled = '';
    }
    now.speed = (now.at - event.clientX) / Math.max(1, event.timeStamp - now.time);
    now.at = event.clientX;
    now.time = event.timeStamp;
    event.currentTarget.style.setProperty('--pull', `${Math.min(0, x)}px`);
  };
  const onPointerEnd = (event: PointerEvent<HTMLDialogElement>) => {
    const now = pull.current;
    pull.current = null;
    if (!now?.going) return;
    const box = event.currentTarget;
    delete box.dataset.pulled;
    if (event.type === 'pointerup' && (now.x - now.at > FAR * box.firstElementChild!.clientWidth || now.speed > FAST)) close();
    else box.style.removeProperty('--pull');
  };
  return (
    <dialog
      ref={dialog}
      className="drawer"
      tabIndex={-1}
      aria-label="Threads and library"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        // Whatever leads somewhere closes it.
        if ((event.target as Element).closest('button.thread, .go, .ib, .boards-of button')) close();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      {children}
    </dialog>
  );
}
