import { useLayoutEffect } from 'react';

import { useWorkspace } from '../store/workspace';
import { canUndo, holdToast, letToastGo, pressToast, toastAt, useToast } from '../toast';

/** The message over the text box. It waits while the pointer or the focus is on it. */
export function Toaster() {
  const { active, library } = useWorkspace();
  const place = library ?? active;
  const toast = useToast();
  // Before anything is drawn, so that what was said of one thread is never seen in another.
  useLayoutEffect(() => toastAt(place), [place]);
  return (
    <div className="toaster" role={toast?.tone === 'error' ? 'alert' : 'status'}>
      {toast ? (
        <div key={toast.id} className="toast" onPointerEnter={holdToast} onPointerLeave={letToastGo} onFocus={holdToast} onBlur={letToastGo}>
          <span>{toast.text}</span>
          {toast.action ? (
            <button
              type="button"
              onClick={pressToast}
            >
              {toast.action.label}
              {canUndo(toast) ? <> <kbd>Ctrl Z</kbd></> : null}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
