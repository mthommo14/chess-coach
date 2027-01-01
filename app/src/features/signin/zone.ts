// Whose clock the app shows. The server says in which zone a player's days and times are read (`players` in GET
// /api/health), and both ways into the app, the browser's and the phone's, learn it here.
import { api } from '@/api/client';
import { becomePlayer, chosenPlayer } from '@/api/player';
import type { Player } from '@/api/types';
import { playersOf, rightChoice } from '@/features/players/usePlayers';
import { setTimeZone } from '@/lib/time';

/** How often a server that did not answer is asked again. */
export const AGAIN_MS = 5000;
/** How long the app waits for the first answer before it opens on the clock it has. */
export const OPEN_MS = 2000;

/** Shows days and times in the zone of the player the app is about. Nothing changes while nobody is here. */
export function showTimesOf(players: readonly Player[]) {
  const right = rightChoice(players, chosenPlayer());
  const zone = right === undefined ? null : playersOf(players, right).loaded?.time_zone;
  if (zone) setTimeZone(zone);
}

/** The phone has no page to say who is playing, so it is about the player that is right here, and every request names them. */
function settle(players: readonly Player[]) {
  const right = rightChoice(players, chosenPlayer());
  if (right !== undefined && right !== chosenPlayer()) becomePlayer(right);
  showTimesOf(players);
}

/**
 * Asks the server who is here and whose clock to show, again and again until it says. `tried` runs after every try, so that the app can
 * open when the first one is over, however it went: also after an answer that cannot be read. A server that is slow to
 * say anything does not hold the app up: `tried` also runs when the first try has taken `OPEN_MS`. Returns how to stop
 * asking.
 */
export function learnTimeZone(tried: () => void): () => void {
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = setTimeout(tried, OPEN_MS);
  const ask = () =>
    void api
      .health()
      .then(({ players }) => {
        if (!over) settle(players);
      })
      .then(
        () => {
          clearTimeout(slow);
          if (!over) tried();
        },
        () => {
          clearTimeout(slow);
          if (over) return;
          tried();
          timer = setTimeout(ask, AGAIN_MS);
        },
      );
  ask();
  return () => {
    over = true;
    clearTimeout(timer);
    clearTimeout(slow);
  };
}
