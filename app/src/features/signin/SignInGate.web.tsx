// What a browser sees first: the app for whoever is here already, the first visit for somebody new, and on the hosted copy
// the way in. It asks the server once who is here, and again only while that does not answer.
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';

import { api, ApiError } from '@/api/client';
import { choosePlayer, chosenPlayer, isNewcomer, KEY as PLAYER_KEY, NOBODY } from '@/api/player';
import { setSite, useSite } from '@/api/site';
import type { Health } from '@/api/types';
import { forgetAnswers, keepOnlyOf, keptAnswer } from '@/features/desktop/answers';
import { KEY as APPEARANCE_KEY } from '@/features/desktop/appearance';
import { serverText } from '@/features/desktop/coach/trouble';
import { allGoUp } from '@/features/desktop/drive/carry';
import { useOnline } from '@/features/desktop/online';
import { Reading } from '@/features/desktop/shell/first/Reading';
import { First } from '@/features/desktop/shell/First';
import { workspace } from '@/features/desktop/store/workspace';
import { Btn } from '@/features/desktop/ui';
import { offerThemBack } from '@/features/players/removed';
import { choiceOf, rightChoice } from '@/features/players/usePlayers';
import { settleAttempts } from '@/features/puzzle/attemptQueue';
import { timeZone } from '@/lib/time';

import { keepSession, sessionHolds } from './session';
import { Door, HalfALink, Join, SignIn } from './SignIn';
import { inviteSecret } from './signInText';
import { AGAIN_MS, showTimesOf } from './zone';

/** Makes the page about somebody who is here. False when the page is loaded again for that. */
function settle({ players, hosted }: Health, open: boolean): boolean {
  // Somebody new was asked for. On the hosted copy nobody can be added.
  if (isNewcomer() && !hosted) return true;
  const chosen = chosenPlayer();
  const right = rightChoice(players, chosen);
  if (right === undefined) {
    if (chosen !== NOBODY) workspace.openAs(NOBODY);
  } else if (right !== chosen) {
    if (open) {
      choosePlayer(right);
      return false;
    }
    workspace.openAs(right);
  }
  showTimesOf(players);
  return true;
}

export function SignInGate({ children }: { readonly children: ReactNode }) {
  const { access, players, hosted } = useSite();
  const [invite] = useState(() => inviteSecret(window.location.pathname, window.location.hash));
  const [failed, setFailed] = useState(false);
  const [zone, setZone] = useState(timeZone);
  /**
   * Somebody who was here before is shown what this browser has kept, before the server has said who is here. On the hosted
   * copy that is for as long as the session holds by its own date. If it was ended somewhere else, the sign-in takes the
   * place of the app.
   */
  const [early] = useState(() => chosenPlayer() !== NOBODY && (hosted ? invite === null && sessionHolds() : workspace.isKept() || keptAnswer('player') !== null));
  const check = useCallback(
    (open = early) =>
      api.health().then(
        (health) => {
          setFailed(false);
          const { hosted: far, signed_in: signedIn } = health;
          // Someone who is in already has no use for an invite.
          if (signedIn && invite !== null) return window.location.replace('/');
          if (signedIn) {
            keepSession(health.session_ends);
            // Also of who was removed in another browser.
            keepOnlyOf(health.players.map(({ id }) => choiceOf(id)));
            if (!settle(health, open)) return;
          }
          setZone(timeZone());
          setSite({ hosted: far, access: signedIn ? 'in' : 'out', players: health.players });
          if (signedIn) offerThemBack();
        },
        () => setFailed(true),
      ),
    [invite, early],
  );
  useEffect(() => {
    void check();
  }, [check]);
  useEffect(() => {
    if (!failed) return undefined;
    const again = setInterval(() => void check(), AGAIN_MS);
    return () => clearInterval(again);
  }, [failed, check]);
  // Another window has gone on as somebody else, perhaps because the player this one is about was removed there.
  useEffect(() => {
    const onStorage = ({ key }: StorageEvent) => {
      if (key === PLAYER_KEY && !isNewcomer()) void check(true);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [check]);

  // The server said so, to this question or to any other.
  useEffect(() => {
    if (access !== 'out') return;
    keepSession(null);
    forgetAnswers();
  }, [access]);

  if (access === 'out') {
    if (invite === null) return <SignIn />;
    return invite === '' ? <HalfALink /> : <Join secret={invite} />;
  }
  if (access === 'in' && players !== null) {
    if (hosted && players.length === 0) return <Empty />;
    // A first visit ends by adding somebody, and then this is about them.
    if (chosenPlayer() === NOBODY) return <First others={players} />;
  }
  if (players !== null || early) {
    // Where the app is open before the server has answered, times already drawn for another zone are drawn again.
    return (
      <Fragment key={zone}>
        <Reading />
        {children}
      </Fragment>
    );
  }
  return failed ? <Away onAgain={() => void check()} /> : null;
}

/** Nothing of the player's is here to show, and the server does not answer. An app that is open says so itself. */
function Away({ onAgain }: { readonly onAgain: () => void }) {
  const { hosted } = useSite();
  const online = useOnline();
  const [first, ...rest] = serverText({ away: true, newer: false, coach: 'unknown' }, { hosted, online: online || !hosted, said: null })!.text.split(/(?<=\.) /);
  return (
    <Door title="Not running">
      <div className="page hello" role="alert">
        <h1 className="lead">{first}</h1>
        <p className="about">{rest.join(' ')}</p>
        <div className="acts">
          <Btn look="quiet" onClick={onAgain}>Try again</Btn>
        </div>
      </div>
    </Door>
  );
}

/** The hosted copy shows what was put there from the computer ChessBrain runs on, and that has not been done. */
const Empty = () => (
  <Door title="No games yet">
    <div className="page hello">
      <h1 className="lead">There is nobody here yet.</h1>
      <p className="about">Games are fetched and looked at on the computer ChessBrain runs on, and come here from there.</p>
      <div className="acts">
        <Btn look="quiet" onClick={() => window.location.reload()}>Look again</Btn>
        <Btn onClick={() => void signOut().catch(() => undefined)}>Sign out</Btn>
      </div>
    </div>
  </Door>
);

/**
 * Ends the session and forgets what this browser kept of the player's, except how the app looks. The threads and the
 * results of puzzles that the server does not have yet go there first, as this browser can have the only ones. With
 * threads that did not go it gives their names and ends nothing, unless that is `meant`.
 */
export async function signOut(meant = false): Promise<readonly string[]> {
  try {
    const left = await allGoUp();
    if (left.length > 0 && !meant) return left;
    await settleAttempts();
    await api.signOut();
  } catch (error) {
    // Already signed out is as good. Anything else, and the session would live on behind a sign-in screen.
    if (!(error instanceof ApiError && error.code === 'unauthorized')) throw error;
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
  return [];
}
