// A player who was just removed, handed over to the page that opens after them, so that it can still be undone there.
import { api, ApiError } from '@/api/client';
import { choosePlayer } from '@/api/player';
import { showToast } from '@/features/desktop/toast';

import { choiceOf } from './usePlayers';

const KEY = 'chess-coach.removed.v1';

/** Remembers whom, for the next page of this window only. */
export function noteRemoved(id: string) {
  try {
    window.sessionStorage.setItem(KEY, id);
  } catch {
    // Without storage the way back is the folder that the server has kept.
  }
}

/** Says that somebody was removed, once, with a way back. */
export function offerThemBack() {
  let id: string | null = null;
  try {
    id = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
  } catch {
    return;
  }
  if (!id) return;
  const removed = id;
  const undo = () =>
    void api.restorePlayer(removed).then(
      (player) => choosePlayer(choiceOf(player.id)),
      (error: unknown) => showToast(error instanceof ApiError ? error.message : 'They could not be brought back. Try again.', { tone: 'error', action: { label: 'Undo', run: undo } }),
    );
  showToast('Removed.', { action: { label: 'Undo', run: undo } });
}
