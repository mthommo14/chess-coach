// Which Chess.com accounts this server has, and which one is loaded. One account today: the player's own.
// When a server has more, this file is the only one that has to know (the hosted copy's `api/player.ts`).
import { api } from '@/api/client';
import type { Profile } from '@/api/types';

import { useResource } from '../resource';

export interface Account {
  readonly id: string;
  readonly name: string;
}

export interface Accounts {
  readonly all: readonly Account[];
  readonly active: Account | null;
  /** Loads the other account's games and boards, by starting the page again. */
  readonly choose: (id: string) => void;
}

/** Boards, chats and drafts are kept apart for each account. */
export const accountKey = (key: string): string => key;

export const useProfile = () => useResource<Profile>('profile', () => api.profile());

export function useAccounts(): Accounts {
  const { data } = useProfile();
  const active = data ? { id: data.player.username, name: data.player.username } : null;
  return { all: active ? [active] : [], active, choose: () => undefined };
}
