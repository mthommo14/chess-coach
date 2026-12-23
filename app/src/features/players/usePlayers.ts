// Whose games the app can show, whose it shows now, and the way to someone else's. Everything a screen needs to offer
// the choice; `PlayerSwitch` is the plainest use of it.
import { useSyncExternalStore } from 'react';

import { choosePlayer, chosenPlayer } from '@/api/player';
import { useSite } from '@/api/site';
import type { Player } from '@/api/types';

export interface Players {
  /** Everyone whose games are here, the usual player first. Empty until the server has answered. */
  readonly players: readonly Player[];
  /** The one on screen, or null until the server has answered. */
  readonly loaded: Player | null;
  /** Starts the app again as this player's. Nothing happens for the one already loaded or an id nobody has. */
  readonly choose: (id: string) => void;
}

export const playerName = (player: Player): string => player.name ?? player.username;

/** What `chosen` (null for the usual player) means in this list. */
export function playersOf(players: readonly Player[], chosen: string | null): Players {
  const usual = players[0] ?? null;
  const loaded = players.find((player) => player.id === chosen) ?? usual;
  return {
    players,
    loaded,
    choose: (id) => {
      if (id !== loaded?.id && players.some((player) => player.id === id)) choosePlayer(id === usual?.id ? null : id);
    },
  };
}

const never = () => () => undefined;

export function usePlayers(): Players {
  const { players } = useSite();
  // The choice holds for as long as the page is open (src/api/player.ts), so there is nothing to listen to.
  const chosen = useSyncExternalStore(never, chosenPlayer, chosenPlayer);
  return playersOf(players, chosen);
}
