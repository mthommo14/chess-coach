// Something over the page that has to be closed before anything else goes on: the search, a question.
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';

/** Closes it from inside, so that the focus goes back too. */
export const closeOver = () => document.querySelector<HTMLDialogElement>('dialog.over-all[open]')?.close();

/** Mounted while it is open. Escape and a press beside it close it, and the focus goes back to where it was. */
export function Over({ label, className, onClose, children }: {
  readonly label: string;
  readonly className: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const onPointerDown = (event: PointerEvent<HTMLDialogElement>) => {
    // A press on the veil lands on the dialog itself.
    const box = event.currentTarget.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (event.target === event.currentTarget && !inside) event.currentTarget.close();
  };
  return (
    <dialog ref={dialog} className={`over-all ${className}`} aria-label={label} onClose={onClose} onPointerDown={onPointerDown}>
      {children}
    </dialog>
  );
}
