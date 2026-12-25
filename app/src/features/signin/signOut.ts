// Out of the hosted copy. What only this browser has goes to the server first, of every player who has used it, and then
// the browser forgets all of them.
import { api, ApiError } from '@/api/client';
import { chosenPlayer, playersWith } from '@/api/player';
import { forgetAnswers } from '@/features/desktop/answers';
import { KEY as APPEARANCE_KEY } from '@/features/desktop/appearance';
import { allGoUp, onlyHere } from '@/features/desktop/drive/carry';
import { THREADS_KEYS, workspace } from '@/features/desktop/store/workspace';
import { showToast } from '@/features/desktop/toast';
import { choiceOf } from '@/features/players/usePlayers';
import { allAttemptsGoUp, ATTEMPTS_KEY, attemptsWaiting } from '@/features/puzzle/attemptQueue';

import { leavingWords, type Left } from './signInText';

const NOTHING: Left = { threads: [], results: 0 };

/** Sends what the server does not have yet, each player's as theirs. Fails when something did not go for a reason that may pass. */
async function everythingGoesUp(): Promise<Left> {
  const { signed_in: signedIn, players } = await api.health();
  const chosen = chosenPlayer();
  // The page can still be used meanwhile, so whoever it is about comes last.
  const all = [...playersWith([...THREADS_KEYS, ATTEMPTS_KEY]).filter((player) => player !== chosen), chosen];
  let left = NOTHING;
  for (const player of all) {
    // Nothing goes up for a player who was removed. Without a session nobody is in the list, and the first request says so.
    const isThere = !signedIn || players.some(({ id }) => choiceOf(id) === player);
    const threads = isThere ? await allGoUp(player) : onlyHere(player);
    const results = await (isThere ? allAttemptsGoUp : attemptsWaiting)(player);
    left = { threads: [...left.threads, ...threads], results: left.results + results };
  }
  return left;
}

async function endSession(meant: boolean): Promise<Left> {
  try {
    const left = await everythingGoesUp();
    if (left.threads.length + left.results > 0 && !meant) return left;
    await api.signOut();
  } catch (error) {
    // It has ended already, and the sign-in is on the page. What has not gone up waits here until somebody is in again.
    if (error instanceof ApiError && error.code === 'unauthorized') return NOTHING;
    throw error;
  }
  // First of all, so that nothing that is still on its way is kept after this, or written down as the page goes.
  forgetAnswers();
  workspace.end();
  try {
    for (const key of Object.keys(window.localStorage)) if (key !== APPEARANCE_KEY) window.localStorage.removeItem(key);
    // Where they were in this window, and what they looked for there.
    window.sessionStorage.clear();
  } catch {
    // No storage, so nothing was kept.
  }
  window.location.replace('/');
  return NOTHING;
}

let ending: Promise<Left> | null = null;

/**
 * Ends the session and forgets what this browser kept of everybody, except how the app looks. What the server does not
 * take is given back, and then nothing has ended, unless that is `meant`. Fails when something cannot go up now.
 */
export function signOut(meant = false): Promise<Left> {
  // A second press waits for the first.
  ending ??= endSession(meant).finally(() => {
    ending = null;
  });
  return ending;
}

/** What the button does: it asks before something is lost, and says so when nobody was signed out. */
export function leave(meant = false) {
  signOut(meant).then(
    (left) => {
      if (left !== NOTHING) showToast(leavingWords(left), { action: { label: 'Sign out anyway', run: () => leave(true) } });
    },
    () => showToast('You are still signed in. Try again.', { tone: 'error' }),
  );
}
