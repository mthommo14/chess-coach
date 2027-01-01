// What a browser sees first: the app for whoever is here already, the first visit for somebody new, and on the hosted copy
// the way in. It asks the server once who is here, and again while that does not answer, or when somebody comes back to a
// page that waits for them: they may have signed in, or answered the first question, in another window.
import { Fragment, useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';

import { api } from '@/api/client';
import { choosePlayer, chosenPlayer, isNewcomer, KEY as PLAYER_KEY, NOBODY } from '@/api/player';
import { setSite, useSite } from '@/api/site';
import type { Health, PlayerDetails } from '@/api/types';
import { forgetAnswers, keepAnswers, keepOnlyOf, keptAnswer } from '@/features/desktop/answers';
import { serverText } from '@/features/desktop/coach/trouble';
import { useOnline } from '@/features/desktop/online';
import { Reading } from '@/features/desktop/shell/first/Reading';
import { First } from '@/features/desktop/shell/First';
import { workspace } from '@/features/desktop/store/workspace';
import { Btn } from '@/features/desktop/ui';
import { offerThemBack } from '@/features/players/removed';
import { choiceOf, rightChoice } from '@/features/players/usePlayers';
import { setTimeZone, timeZone } from '@/lib/time';

import { forgetOthers } from './forget';
import { endSession, keepSession, lastEmail, sessionHolds } from './session';
import { Door, SignIn } from './SignIn';
import { AGAIN_MS, showTimesOf } from './zone';

/** Somebody is in. What this browser has kept of anybody else goes, before it is shown to them. Whether it was another account. */
function welcome({ hosted, players, session_ends: ends, account = null }: Health): boolean {
  const theirs = players.map(({ id }) => choiceOf(id));
  const another = account !== null && lastEmail()?.toLowerCase() !== account.email.toLowerCase();
  if (hosted) forgetOthers(theirs, another);
  keepSession(ends, account?.email ?? null, players.length > 0);
  // Also of who was removed in another browser.
  keepOnlyOf(theirs);
  return another;
}

/** Makes the page about somebody who is here. False when the page is loaded again for that. */
function settle({ players, hosted }: Health, open: boolean, another: boolean): boolean {
  // Somebody new was asked for. On the hosted copy everybody has one player.
  if (isNewcomer() && !hosted) return true;
  const chosen = chosenPlayer();
  const right = rightChoice(players, chosen);
  if (right === undefined) {
    // Nobody before can have been the first visit of somebody else.
    if (chosen !== NOBODY || another) workspace.openAs(NOBODY);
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

/** Loads the page from its beginning for whoever is in now. Nothing that a part of this one still has in its memory is in that. */
function loadAfresh({ players }: Health) {
  const right = rightChoice(players, chosenPlayer());
  // Somebody new has no player yet. Where nothing can be kept, the page that opens finds the one of the account by itself.
  if (right === undefined || !choosePlayer(right)) window.location.replace('/');
}

/** The zone to begin with, which is that of the player as this browser last knew them. */
function zoneAtFirst(): string {
  const player = keptAnswer('player')?.data as PlayerDetails | undefined;
  if (player?.time_zone) setTimeZone(player.time_zone);
  return timeZone();
}

export function SignInGate({ children }: { readonly children: ReactNode }) {
  const { access, players, hosted } = useSite();
  const [failed, setFailed] = useState(false);
  const [zone, setZone] = useState(zoneAtFirst);
  /**
   * Somebody who was here before is shown what this browser has kept, before the server has said who is here. On the hosted
   * copy that is for as long as the session holds by its own date. If it was ended somewhere else, the sign-in takes the
   * place of the app.
   */
  const [early] = useState(() => chosenPlayer() !== NOBODY && (hosted ? sessionHolds() : workspace.isKept() || keptAnswer('player') !== null));
  /**
   * The account this page has been about since it was loaded, and null until the first answer. So it is never loaded again for
   * the first, whatever the browser keeps.
   */
  const whose = useRef<string | null>(null);
  /** Whether somebody else is in now than before in this page. */
  const isElse = useCallback(({ account = null }: Health): boolean => {
    const before = whose.current;
    whose.current = account?.email.toLowerCase() ?? before;
    return before !== null && before !== whose.current;
  }, []);
  const check = useCallback(
    (open = early) =>
      api.health().then(
        (health) => {
          setFailed(false);
          const { hosted: far, signed_in: signedIn, account = null } = health;
          if (signedIn) {
            const another = welcome(health);
            if (isElse(health)) return loadAfresh(health);
            if (!settle(health, open, another)) return;
          }
          setZone(timeZone());
          setSite({ hosted: far, access: signedIn ? 'in' : 'out', players: health.players, account });
          if (signedIn) offerThemBack();
        },
        () => setFailed(true),
      ),
    [early, isElse],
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

  /**
   * The code was right. Whoever has a player gets a fresh page, so that nothing that failed while they were signed out is
   * kept. Somebody new goes on in this one, unless it was about somebody else. False when the browser did not keep the cookie.
   */
  const enter = useCallback(async () => {
    const health = await api.health();
    if (!health.signed_in) return false;
    const another = welcome(health);
    if (isElse(health) || health.players.length > 0) {
      loadAfresh(health);
      return true;
    }
    settle(health, false, another);
    keepAnswers();
    setSite({ hosted: health.hosted, access: 'in', players: health.players, account: health.account });
    return true;
  }, [isElse]);
  const waits = hosted && (access === 'out' || players?.length === 0);
  const lookAgain = useEffectEvent(() => {
    if (document.visibilityState !== 'visible') return;
    void (access === 'out' ? enter().catch(() => undefined) : check(true));
  });
  useEffect(() => {
    if (!waits) return undefined;
    document.addEventListener('visibilitychange', lookAgain);
    return () => document.removeEventListener('visibilitychange', lookAgain);
  }, [waits]);

  // The page as it was last lies over the app until that has got as far (early/keep.ts), and what comes in its place never does.
  const alone = access === 'out' || players?.length === 0;
  useEffect(() => {
    if (alone) window.firstScreen?.give();
  }, [alone]);

  // The server said so, to this question or to any other.
  useEffect(() => {
    if (access !== 'out') return;
    endSession();
    forgetAnswers();
  }, [access]);

  if (access === 'out') return <SignIn onIn={enter} />;
  if (access === 'in' && players !== null) {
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
