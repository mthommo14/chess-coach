// Whether this is the hosted copy, and whether this browser may use it. The answer comes from GET /api/health.
import { useSyncExternalStore } from 'react';

import type { Player } from './types';

export interface Site {
  /** On the internet, behind a sign-in, with no computer of its own to fetch and analyse games on. */
  readonly hosted: boolean;
  /** `checking` is only for a page made for hosting. It shows nothing until it knows, unless a session still holds by its own date. */
  readonly access: 'checking' | 'in' | 'out';
  /** Whose games are here, the usual player first. Null until the server has said. */
  readonly players: readonly Player[] | null;
}

// scripts/deploy.sh marks the page. Without the mark the app opens at once, as it does on the player's own computer.
const FOR_HOSTING = typeof document !== 'undefined' && document.documentElement?.dataset?.hosted === 'yes';

let site: Site = { hosted: FOR_HOSTING, access: FOR_HOSTING ? 'checking' : 'in', players: null };
const listeners = new Set<() => void>();

const cardOf = ({ id, site: at, username, name, time_zone, time_class, added_here }: Player): Player => ({ id, site: at, username, name, time_zone, time_class, added_here });

export function setSite(next: Site) {
  if (JSON.stringify(next) === JSON.stringify(site)) return;
  site = next;
  for (const listener of listeners) listener();
}

/** A player was added here, or changed. */
export function setPlayer(player: Player) {
  const card = cardOf(player);
  const players = site.players ?? [];
  const known = players.some((one) => one.id === card.id);
  setSite({ ...site, players: known ? players.map((one) => (one.id === card.id ? card : one)) : [...players, card] });
}

/** A request was refused for want of a session: it ran out, or it was ended in another tab. */
export function sessionEnded() {
  if (site.hosted) setSite({ hosted: true, access: 'out', players: null });
}

export const isHosted = () => site.hosted;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSite(): Site {
  return useSyncExternalStore(subscribe, () => site, () => site);
}
