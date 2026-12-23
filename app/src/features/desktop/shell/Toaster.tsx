import { hideToast, holdToast, letToastGo, useToast } from '../toast';

/** The message in the middle under the board. It waits while the pointer or the focus is on it. */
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
              onClick={() => {
                const { run } = toast.action!;
                hideToast();
                run();
              }}
            >
              {toast.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
