// The way into the hosted copy: an email address and the code that is sent to it, or an invite. It is the page of the
// first visit, with a board that shows an opening while the email is on its way.
import '@/features/desktop/styles/sign-in.css';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { api, ApiError } from '@/api/client';
import { useAppearance } from '@/features/desktop/appearance';
import { DeskBoard } from '@/features/desktop/board/DeskBoard';
import { usePage } from '@/features/desktop/page';
import { Alone } from '@/features/desktop/shell/first/Alone';
import { Btn, Field } from '@/features/desktop/ui';

import { AGAIN_SECONDS, cleanCode, sendAgainText } from './signInText';
import { openingOf } from './today';

const noMove = () => undefined;

/** A page before the app, whatever stands in its sheet: a board that nobody has to do anything with. */
export function Door({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const { board } = useAppearance();
  usePage(board === 'threads' ? 'blue' : board);
  useEffect(() => {
    document.title = `${title} | ChessBrain`;
  }, [title]);
  const [today] = useState(() => openingOf(new Date()));
  return (
    <Alone board={(size) => <DeskBoard fen={today.fen} orientation="white" size={size} lastMove={today.last} interactive={false} onMove={noMove} />} under={today.name}>
      {children}
    </Alone>
  );
}

const wordsOf = (error: unknown) => (error instanceof ApiError ? error.message : 'Something went wrong. Try again.');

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

/** An invite link that lost its end on the way, as some mail programs cut it: there is nothing to come in with. */
export const HalfALink = () => (
  <Door title="Invited">
    <div className="page hello" role="alert">
      <h1 className="lead">This link is not complete.</h1>
      <p className="about">Its end is missing. Copy the whole link and open it again, or ask for a new one.</p>
      <div className="acts">
        <Btn look="quiet" onClick={() => window.location.replace('/')}>Sign in with a code</Btn>
      </div>
    </div>
  </Door>
);

/** One step for someone with an invite link: an address to be known by, and they are in. */
export function Join({ secret }: { readonly secret: string }) {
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
      setProblem(wordsOf(error));
      setBusy(false);
    }
  };
  return (
    <Door title="Invited">
      <form className="page hello" onSubmit={(event) => void submit(event)}>
        <h1 className="lead">You have been invited.</h1>
        <p className="about">Your email address only says who uses this link. Nothing is sent to it.</p>
        <Field
          bare
          autoFocus
          required
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="Your email address"
          maxLength={254}
          value={email}
          problem={problem}
          onChange={(event) => setEmail(event.target.value)}
          action={<Btn type="submit" look="ink" busy={busy}>Come in</Btn>}
        />
        {problem === null && <p className="help">Keep the link. With the same address it opens ChessBrain in your other browsers too, until it is ended or 30 days old.</p>}
      </form>
    </Door>
  );
}

/** Two short steps: where to send the email, then the code that is in it. */
export function SignIn() {
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'in' | 'again' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const [wait, startWait] = useCountdown();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
  }, [step]);

  const ask = async (which: 'in' | 'again', what: () => Promise<unknown>, then: () => void) => {
    if (busy) return;
    setBusy(which);
    setProblem(null);
    setAgain(false);
    try {
      await what();
      then();
    } catch (error) {
      setProblem(wordsOf(error));
      field.current?.focus();
    } finally {
      setBusy(null);
    }
  };
  const sendCode = () => api.askForCode(email.trim()).then(startWait);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (step === 'email') void ask('in', sendCode, () => setStep('code'));
    // A fresh page: nothing that failed while signed out is kept.
    else void ask('in', () => api.signIn(email.trim(), cleanCode(code)), () => window.location.reload());
  };
  const back = () => {
    setStep('email');
    setCode('');
    setProblem(null);
    setAgain(false);
  };

  return (
    <Door title="Sign in">
      <form key={step} className="page hello" onSubmit={submit}>
        {step === 'email' ? (
          <>
            <h1 className="lead">Welcome back.</h1>
            <p className="about">I send you a code, and with it you are in. If you were invited, open your invite link instead.</p>
            <Field
              ref={field}
              bare
              required
              label="Email"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="Your email address"
              maxLength={254}
              value={email}
              problem={problem}
              onChange={(event) => setEmail(event.target.value)}
              action={<Btn type="submit" look="ink" busy={busy === 'in'}>Send me a code</Btn>}
            />
          </>
        ) : (
          <>
            <h1 className="lead">The code is on its way to you.</h1>
            <p className="about">It can take a minute, so look in spam too. It only comes when {email.trim()} is the address you use here.</p>
            <Field
              ref={field}
              bare
              required
              label="The code from the email"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="The code from the email"
              pattern="\s*(\d\s*){6,10}"
              title="The digits from the email"
              maxLength={20}
              value={code}
              problem={problem}
              hint={again ? 'Another one is on its way. Only the newest works.' : null}
              onChange={(event) => setCode(event.target.value)}
              action={<Btn type="submit" look="ink" busy={busy === 'in'}>Come in</Btn>}
            />
            <div className="acts between">
              <Btn icon="chevron-left" onClick={back}>Another address</Btn>
              <Btn busy={busy === 'again'} disabled={wait > 0} onClick={() => void ask('again', sendCode, () => setAgain(true))}>{sendAgainText(wait)}</Btn>
            </div>
          </>
        )}
      </form>
    </Door>
  );
}
