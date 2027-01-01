// Whether this is the hosted copy, and whether this browser may use it. The answer comes from GET /api/health.
import { useSyncExternalStore } from 'react';

import type { Player, SignedIn } from './types';

interface Site {
  /** On the internet, behind a sign-in. */
  readonly hosted: boolean;
  /** `checking` is only for a page made for hosting. It shows nothing until it knows, unless a session still holds by its own date. */
  readonly access: 'checking' | 'in' | 'out';
  /** Whose games are here, the usual player first. Null until the server has said. */
  readonly players: readonly Player[] | null;
  /** Who is signed in on the hosted copy, and null anywhere else. */
  readonly account: SignedIn | null;
}

// scripts/deploy.sh marks the page. Without the mark the app opens at once, as it does on the player's own computer.
const FOR_HOSTING = typeof document !== 'undefined' && document.documentElement?.dataset?.hosted === 'yes';

let site: Site = { hosted: FOR_HOSTING, access: FOR_HOSTING ? 'checking' : 'in', players: null, account: null };
const listeners = new Set<() => void>();

const cardOf = ({ id, site: at, username, name, time_zone, time_class, since, games_asked, added_here }: Player): Player => ({ id, site: at, username, name, time_zone, time_class, since, games_asked, added_here });

export function setSite({ account = null, ...rest }: Omit<Site, 'account'> & Partial<Pick<Site, 'account'>>) {
  const next: Site = { ...rest, account };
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

/** The question about an account on Chess.com or Lichess does not come again. */
export function setLinkAsked() {
  if (site.account) setSite({ ...site, account: { ...site.account, link_asked: true } });
}

/** A request was refused for want of a session: it ran out, or it was ended in another tab. */
export function sessionEnded() {
  if (site.hosted) setSite({ hosted: true, access: 'out', players: null });
}

export const isHosted = () => site.hosted;
export const siteNow = (): Site => site;

/**
 * Whether there is a computer that fetches this player's games and looks at them. For a player from the settings of the
 * hosted copy that is the owner's own, and what is asked for here never reaches it.
 */
export const canFetch = (hosted: boolean, player: Pick<Player, 'added_here'> | null): boolean => !hosted || player?.added_here === true;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSite(): Site {
  return useSyncExternalStore(subscribe, () => site, () => site);
}
