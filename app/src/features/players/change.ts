// Changing something about the player: kept by the server, and then true everywhere at once.
import { api } from '@/api/client';
import { setPlayer } from '@/api/site';
import type { PlayerChange, PlayerDetails } from '@/api/types';
import { invalidate, provide } from '@/features/desktop/resource';

/** What is worked out from a level: what comes next, the puzzles that suit, how strong Stockfish plays. */
const BY_LEVEL = ['path', 'strength', 'sets:training', 'starts', 'brilliant'];
/** And what else is about one kind of game only. */
const BY_KIND = [...BY_LEVEL, 'progress', 'patterns', 'games', 'lessons'];

export async function changePlayer(change: PlayerChange): Promise<PlayerDetails> {
  const player = await api.changePlayer(change);
  provide('player', player);
  setPlayer(player);
  ('time_class' in change || 'site' in change ? BY_KIND : 'level' in change ? BY_LEVEL : []).forEach(invalidate);
  return player;
}
