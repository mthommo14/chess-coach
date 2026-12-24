// Whose games the app can show, whose it shows now, and the way to someone else's.
import { useSyncExternalStore } from 'react';

import { choosePlayer, chosenPlayer } from '@/api/player';
import { useSite } from '@/api/site';
import type { Player } from '@/api/types';

/** The player the server means when nobody is named. */
const USUAL = 'main';

export interface Players {
  /** Everyone whose games are here, the usual player first. Empty until the server has answered. */
  readonly players: readonly Player[];
  /** The one on screen, or null until the server has answered. */
  readonly loaded: Player | null;
  /** Starts the app again as this player's. Nothing happens for the one already loaded or an id nobody has. */
  readonly choose: (id: string) => void;
}

/** How a player is kept as the choice of this browser: the usual one is no choice at all. */
export const choiceOf = (id: string): string | null => (id === USUAL ? null : id);

/** The choice to go by: the one that is kept while that player is here, otherwise the first player. Undefined when nobody is here. */
export function rightChoice(players: readonly Player[], chosen: string | null): string | null | undefined {
  if (players.some(({ id }) => choiceOf(id) === chosen)) return chosen;
  return players[0] && choiceOf(players[0].id);
}

/** What `chosen` (null for the usual player) means in this list. */
export function playersOf(players: readonly Player[], chosen: string | null): Players {
  const loaded = players.find(({ id }) => choiceOf(id) === chosen) ?? null;
  return {
    players,
    loaded,
    choose: (id) => {
      if (id !== loaded?.id && players.some((player) => player.id === id)) choosePlayer(choiceOf(id));
    },
  };
}

/** What a player is called on the screen: the name they gave, or the one of their account. */
export const calledOf = ({ name, username }: Pick<Player, 'name' | 'username'>): string => name || username || 'You';

const never = () => () => undefined;
const NONE: readonly Player[] = [];

export function usePlayers(): Players {
  const { players } = useSite();
  // The choice changes in an open page only when a first visit ends, and then the list changes with it.
  const chosen = useSyncExternalStore(never, chosenPlayer, chosenPlayer);
  return playersOf(players ?? NONE, chosen);
}
