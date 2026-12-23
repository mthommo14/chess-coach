import { canUndo, holdToast, letToastGo, pressToast, useToast } from '../toast';

/** The message over the text box. It waits while the pointer or the focus is on it. */
export function Toaster() {
  const toast = useToast();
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
