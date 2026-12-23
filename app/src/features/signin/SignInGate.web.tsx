import '@/features/desktop/desktop.css';
import '@/features/desktop/styles/parts.css';
import '@/features/desktop/styles/sign-in.css';

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { api, ApiError } from '@/api/client';
import { choosePlayer, chosenPlayer } from '@/api/player';
import { setSite, useSite } from '@/api/site';
import { KEY as APPEARANCE_KEY, useAppearance } from '@/features/desktop/appearance';
import { Lockup } from '@/features/desktop/Brand';
import { cssVariables } from '@/features/desktop/palette';
import { useScheme } from '@/features/desktop/scheme';
import { Blank, Btn, Notice } from '@/features/desktop/ui';
import { playersOf } from '@/features/players/usePlayers';
import { setTimeZone, timeZone } from '@/lib/time';

import { AGAIN_SECONDS, cleanCode, inviteSecret, sendAgainText } from './signInText';

/** How often a server that did not answer is asked again. */
const AGAIN_MS = 10_000;

/** Shows the app to a browser that may use it. On the player's own computer that is every browser. */
export function SignInGate({ children }: { readonly children: ReactNode }) {
  const { access } = useSite();
  const [invite] = useState(() => inviteSecret(window.location.pathname, window.location.hash));
  const [failed, setFailed] = useState<string | null>(null);
  const [zone, setZone] = useState(timeZone);
  const check = useCallback(
    () =>
      api.health().then(
        (health) => {
          setFailed(null);
          const chosen = chosenPlayer();
          // The player this browser remembers is not here any more: start again with the usual one.
          if (health.signed_in && chosen && !health.players.some((player) => player.id === chosen)) return choosePlayer(null);
          // Someone who is in already has no use for an invite.
          if (health.signed_in && invite !== null) return window.location.replace('/');
          const { loaded } = playersOf(health.players, chosen);
          if (loaded) {
            setTimeZone(loaded.time_zone);
            setZone(timeZone());
          }
          setSite({ hosted: health.hosted, access: health.signed_in ? 'in' : 'out', players: health.players });
        },
        // An app that is already open says for itself that the server is away.
        (error: unknown) => setFailed(error instanceof ApiError ? error.message : 'Something went wrong.'),
      ),
    [invite],
  );
  useEffect(() => {
    void check();
  }, [check]);
  useEffect(() => {
    if (!failed) return;
    const again = setInterval(() => void check(), AGAIN_MS);
    return () => clearInterval(again);
  }, [failed, check]);
  // Where the app is open before the server has answered, times already drawn for another zone are drawn again.
  if (access === 'in') return <Fragment key={zone}>{children}</Fragment>;
  if (access === 'out') return <Page>{invite === null ? <SignIn /> : <Join secret={invite} />}</Page>;
  return (
    <Page>
      {failed ? <Blank alert title="ChessBrain is not answering" detail={failed} action={<Btn look="primary" icon="rotate-ccw" onClick={() => void check()}>Try again</Btn>} /> : null}
    </Page>
  );
}

/** Ends the session and forgets what this browser kept of the player's, except how the app looks. */
export async function signOut(): Promise<void> {
  try {
    await api.signOut();
  } catch (error) {
    // Already signed out is as good. Anything else, and the session would live on behind a sign-in screen.
    if (!(error instanceof ApiError && error.code === 'unauthorized')) throw error;
  }
  try {
    for (const key of Object.keys(window.localStorage)) if (key !== APPEARANCE_KEY) window.localStorage.removeItem(key);
  } catch {
    // No storage, so nothing was kept.
  }
  window.location.replace('/');
}

function Page({ children }: { readonly children: ReactNode }) {
  const { board } = useAppearance();
  const scheme = useScheme();
  const variables = useMemo(() => cssVariables(scheme, board), [scheme, board]);
  useLayoutEffect(() => {
    document.title = 'Sign in | ChessBrain';
    document.body.style.backgroundColor = variables['--ground']!;
    document.documentElement.style.colorScheme = scheme;
    return () => {
      document.body.style.backgroundColor = '';
      document.documentElement.style.colorScheme = '';
    };
  }, [variables, scheme]);
  return (
    <div className="cc" data-theme={scheme} style={variables}>
      <main className="sign-in">{children}</main>
    </div>
  );
}

/** Seconds left of the wait before another email, by the clock, because a phone stops the page while its mail is open. */
function useCountdown(): readonly [number, () => void] {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => {
      const now = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(now);
      if (now === 0) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [until]);
  const start = useCallback(() => {
    setUntil(Date.now() + AGAIN_SECONDS * 1000);
    setLeft(AGAIN_SECONDS);
  }, []);
  return [left, start];
}

/** One step for someone with an invite link: an address to be known by, and they are in. */
function Join({ secret }: { readonly secret: string }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.join(secret, email.trim());
      window.location.replace('/'); // a fresh page, without the secret in its address
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };
  return (
    <form className="sign-in-card" onSubmit={(event) => void submit(event)}>
      <Lockup />
      <div>
        <h1>You are invited</h1>
        <p>ChessBrain goes through your Chess.com games with you. Your email address only shows who uses this link. Nothing is sent to it.</p>
      </div>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      <div>
        <label className="field-label" htmlFor="join-email">Email</label>
        <input id="join-email" type="email" name="email" autoComplete="email" autoFocus required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
      </div>
      <Btn type="submit" look="primary" busy={busy}>Open ChessBrain</Btn>
      <p className="help">Keep this link: with the same email it also opens ChessBrain in your other browsers, until it is ended or 30 days old.</p>
    </form>
  );
}

/** Two short steps: where to send the email, then the code that is in it. */
function SignIn() {
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const [wait, startWait] = useCountdown();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
  }, [step]);

  const ask = async (what: () => Promise<unknown>, then: () => void) => {
    setBusy(true);
    setProblem(null);
    setAgain(false);
    try {
      await what();
      then();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
      field.current?.focus();
    } finally {
      setBusy(false);
    }
  };
  const sendCode = () => api.askForCode(email.trim()).then(startWait);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (step === 'email') {
      void ask(sendCode, () => setStep('code'));
    } else {
      // A fresh page: nothing that failed while signed out is kept.
      void ask(() => api.signIn(email.trim(), cleanCode(code)), () => window.location.reload());
    }
  };
  const back = () => {
    setStep('email');
    setCode('');
    setProblem(null);
    setAgain(false);
  };

  return (
    <form className="sign-in-card" onSubmit={submit}>
      <Lockup />
      <div>
        <h1>{step === 'email' ? 'Sign in' : 'Enter the code from the email'}</h1>
        <p>
          {step === 'email' ? (
            'You will get an email with a code to sign in with.'
          ) : (
            <>
              If <strong>{email.trim()}</strong> can sign in here, an email is on its way. It can take a minute, so look in spam too.
            </>
          )}
        </p>
      </div>
      {problem ? <Notice tone="error">{problem}</Notice> : again ? <Notice>Asked for another. It can take a minute, and only the newest code works.</Notice> : null}
      {step === 'email' ? (
        <div>
          <label className="field-label" htmlFor="sign-in-email">Email</label>
          <input ref={field} id="sign-in-email" key="email" type="email" name="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
      ) : (
        <div>
          <label className="field-label" htmlFor="sign-in-code">Code</label>
          <input
            ref={field}
            id="sign-in-code"
            key="code"
            className="code"
            type="text"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            pattern="\s*(\d\s*){6,10}"
            title="The digits from the email"
            maxLength={20}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </div>
      )}
      <Btn type="submit" look="primary" busy={busy}>
        {step === 'email' ? 'Email me the code' : 'Sign in'}
      </Btn>
      {step === 'email' ? <p className="help">If you were invited, open your invite link again instead.</p> : null}
      {step === 'code' ? (
        <div className="between">
          <Btn icon="arrow-left" onClick={back}>Other address</Btn>
          <Btn disabled={busy || wait > 0} onClick={() => void ask(sendCode, () => setAgain(true))}>{sendAgainText(wait)}</Btn>
        </div>
      ) : null}
    </form>
  );
}
