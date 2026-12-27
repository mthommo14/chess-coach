// The question before somebody is removed. What happens can be undone, and the page that opens after it offers that.
import { api } from '@/api/client';
import { choosePlayer } from '@/api/player';
import type { Player, PlayerDetails } from '@/api/types';
import { noteRemoved } from '@/features/players/removed';
import { choiceOf } from '@/features/players/usePlayers';

import { Question } from './Question';
import { removing } from './words';

/** Mounted while it is open. `others` are who is here besides them: the first of them comes on. */
export function Remove({ player, others, onClose }: { readonly player: PlayerDetails; readonly others: readonly Player[]; readonly onClose: () => void }) {
  const remove = async () => {
    const { id } = await api.removePlayer();
    noteRemoved(id);
    choosePlayer(others[0] ? choiceOf(others[0].id) : null);
    // The page is loaded again.
    await new Promise(() => undefined);
  };
  return <Question {...removing(player)} yes="Remove" no="Keep" onYes={remove} onClose={onClose} />;
}
