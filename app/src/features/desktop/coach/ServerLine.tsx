// One line over the text box when something stands between the player and an answer: known before the question is asked.
import { useSyncExternalStore } from 'react';

import { useServer } from '@/api/server';
import { isHosted } from '@/api/site';
import type { TurnError } from '@/features/chat/chatReducer';

import { Btn } from '../ui';
import { serverText } from './trouble';

function followNetwork(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** `said` is why the last question has no answer, which the talk says already. */
export function ServerLine({ said }: { readonly said: TurnError['kind'] | null }) {
  const server = useServer();
  const online = useSyncExternalStore(followNetwork, () => navigator.onLine, () => true);
  const line = serverText(server, { hosted: isHosted(), online, said });
  return (
    <div role="status">
      {line ? (
        <div className="heed">
          <span>{line.text}</span>
          {line.reload ? <Btn look="quiet" onClick={() => window.location.reload()}>Load it again</Btn> : null}
        </div>
      ) : null}
    </div>
  );
}
