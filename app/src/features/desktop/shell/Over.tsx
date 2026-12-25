// Something over the page that has to be closed before anything else goes on: the search, a question.
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';

import { layOver } from '../over';

/** Closes the window that something was pressed in, so that the focus goes back too. Another window can lie under it. */
export const closeOver = ({ currentTarget }: { readonly currentTarget: Element }) => currentTarget.closest('dialog')?.close();

/** Mounted while it is open. Escape, a press beside it and the browser's Back close it, and the focus goes back to where it was. */
export function Over({ label, className, onClose, children }: {
  readonly label: string;
  readonly className: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return layOver(() => dialog.current?.close());
  }, []);
  const onPointerDown = (event: PointerEvent<HTMLDialogElement>) => {
    // A press on the veil lands on the dialog itself.
    const box = event.currentTarget.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (event.target === event.currentTarget && !inside) event.currentTarget.close();
  };
  return (
    <dialog ref={dialog} className={`over-all ${className}`} data-ground="paper" aria-label={label} onClose={onClose} onPointerDown={onPointerDown}>
      {children}
    </dialog>
  );
}
