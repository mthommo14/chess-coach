// One line over the text box when something stands between the player and an answer: known before the question is asked.
import { useServer } from '@/api/server';
import { isHosted } from '@/api/site';
import type { TurnError } from '@/features/chat/chatReducer';

import { useOnline } from '../online';
import { Btn } from '../ui';
import { serverText } from './trouble';

/** `said` is why the last question has no answer, which the talk says already. */
export function ServerLine({ said }: { readonly said: TurnError['kind'] | null }) {
  const server = useServer();
  const online = useOnline();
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
