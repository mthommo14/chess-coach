import { Icon } from '../Icon';
import { hideToast, useToast } from '../toast';

export function Toaster() {
  const toast = useToast();
  return (
    <div className="toaster" role={toast?.tone === 'error' ? 'alert' : 'status'}>
      {toast ? (
        <div key={toast.id} className={`toast ${toast.tone}`}>
          {toast.tone === 'error' ? <Icon name="circle-alert" /> : null}
          <span>{toast.text}</span>
          {toast.action ? (
            <button
              type="button"
              onClick={() => {
                toast.action!.run();
                hideToast();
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
