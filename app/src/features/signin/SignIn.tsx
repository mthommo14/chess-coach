// The way into the hosted copy: an email address, and the code that is sent to it. Somebody new and somebody who comes back
// do the same. It is the page of the first visit, with a board that shows an opening while the email is on its way.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { api, ApiError } from '@/api/client';
import { hereAt } from '@/api/clock';
import { useAppearance } from '@/features/desktop/appearance';
import { DeskBoard } from '@/features/desktop/board/DeskBoard';
import { usePage } from '@/features/desktop/page';
import { Alone } from '@/features/desktop/shell/first/Alone';
import { hasKeys } from '@/features/desktop/shell/first/focusBack';
import { toClipboard } from '@/features/desktop/take/clipboard';
import { showToast } from '@/features/desktop/toast';
import { Btn, Field } from '@/features/desktop/ui';

import { clockText, whenText } from './clockWords';
import { wasDeleted } from './forget';
import { appHere } from './inApp';
import { keepPending, readPending, type Pending } from './pending';
import { knownHere } from './session';
import { againText, cleanCode, CODE_LENGTH, isAddress, newCodeText, NO_ADDRESS, NO_COOKIE, notInText, notSentText, type Refusal } from './signInText';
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

const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiError
    ? { code: error.code, message: error.message, status: error.status, retryAt: hereAt(error.retryAt) }
    : { code: 'failed', message: 'Something went wrong. Try again.', status: null, retryAt: null };

const TICK_MS = 250;
/** The time, going on until `until`. It goes by the clock, because a phone stops the page while its mail is open. */
function useNow(until: number): readonly [number, () => void] {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const look = () => setNow(Date.now());
    const timer = setInterval(() => {
      look();
      if (Date.now() >= until) clearInterval(timer);
    }, TICK_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [until]);
  return [now, () => setNow(Date.now())];
}

/** A page before the app about something other than its first field: `lead` says what, and `children` what to do. */
type View = 'email' | 'code' | 'nothing' | 'over' | 'blocked';

function viewOf(pending: Pending | null, now: number, nothing: boolean): View {
  if (!pending || pending.left) return 'email';
  if (pending.blockedUntil !== null) return 'blocked';
  if (pending.expiresAt <= now) return 'over';
  return nothing ? 'nothing' : 'code';
}

/** `onIn` is told that the code was right, and says whether this browser is in. */
export function SignIn({ onIn }: { readonly onIn: () => Promise<boolean> }) {
  const [known] = useState(() => knownHere());
  const [inside] = useState(appHere);
  const [pending, setPending] = useState(() => readPending());
  const [email, setEmail] = useState(pending?.email ?? known?.email ?? '');
  const [code, setCode] = useState('');
  const [nothing, setNothing] = useState(false);
  const [busy, setBusy] = useState<'send' | 'in' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [now, look] = useNow(pending ? Math.max(pending.againAt, pending.expiresAt, pending.blockedUntil ?? 0) : 0);
  const view = viewOf(pending, now, nothing);

  const field = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLHeadingElement>(null);
  const last = useRef<View | null>(null);
  useEffect(() => {
    const first = last.current === null;
    last.current = view;
    // The keyboard of a phone comes up for a field that somebody was led to, and not over a page that has just been opened.
    if (field.current && (!first || hasKeys())) field.current.focus();
    else if (!first) top.current?.focus();
  }, [view]);
  useEffect(() => {
    if (wasDeleted()) showToast('Your account and everything in it is deleted.');
  }, []);

  const keep = (next: Pending | null) => {
    keepPending(next);
    setPending(next);
    look();
  };
  const say = (what: string) => {
    setProblem(what);
    field.current?.focus();
  };
  const begin = (what: 'send' | 'in') => {
    setBusy(what);
    setProblem(null);
    setHint(null);
  };

  const send = async (to: string) => {
    if (busy) return;
    begin('send');
    // The same address again gets the same code, or one that takes its place.
    const before = pending?.email.toLowerCase() === to.toLowerCase() ? pending : null;
    try {
      const { ask, sent, again_at: again, expires_at: expires } = await api.askForCode(to, before?.ask ?? null);
      const at = Date.now();
      keep({ email: to, ask, sentAt: sent || !before ? at : before.sentAt, againAt: hereAt(again) ?? at, expiresAt: hereAt(expires) ?? at, blockedUntil: null, left: false });
      setNothing(false);
      if (sent) setCode('');
      if (!sent) setHint('I sent one a moment ago, and it still works.');
      else if (before) setHint('Another one is on its way. Only the newest works.');
    } catch (error) {
      say(notSentText(refusalOf(error), navigator.onLine, Date.now()));
    } finally {
      setBusy(null);
    }
  };

  const enter = async (digits: string) => {
    if (busy || !pending) return;
    if (digits.length < CODE_LENGTH) return say(`The code has ${CODE_LENGTH} digits.`);
    begin('in');
    try {
      await api.signIn(pending.ask, digits);
      keepPending(null);
      if (await onIn()) return; // the page goes, and the button stays busy until then
      say(NO_COOKIE);
    } catch (error) {
      const refusal = refusalOf(error);
      const at = Date.now();
      if (refusal.code === 'too_many') keep({ ...pending, blockedUntil: refusal.retryAt ?? pending.expiresAt });
      // Perhaps it was used here already, and only the answer was lost on the way.
      else if (refusal.code === 'expired' && (await onIn().catch(() => false))) return;
      else if (refusal.code === 'expired') keep({ ...pending, expiresAt: Math.min(pending.expiresAt, at) });
      else {
        say(notInText(refusal, navigator.onLine, at));
        // What is typed next takes its place.
        field.current?.select();
      }
    }
    setBusy(null);
  };
  const type = (value: string) => {
    const digits = cleanCode(value);
    setCode(digits);
    setProblem(null);
    if (digits.length === CODE_LENGTH && digits !== code) void enter(digits);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (view === 'code') return void enter(code);
    if (view !== 'email') return;
    const to = email.trim();
    if (to === '') return field.current?.focus();
    if (!isAddress(to)) return say(NO_ADDRESS);
    void send(to);
  };
  const another = () => {
    if (!pending) return;
    keep({ ...pending, left: true });
    setNothing(false);
    setProblem(null);
    setHint(null);
  };
  const turn = (to: boolean) => {
    setNothing(to);
    setProblem(null);
    setHint(null);
  };

  const to = <b>{pending?.email}</b>;
  const trouble = problem ? <p className="problem" role="alert">{problem}</p> : null;
  return (
    <Door title="Sign in">
      <form key={view} className="page hello" noValidate onSubmit={submit}>
        {view === 'email' ? (
          <>
            <h1 ref={top} className="lead" tabIndex={-1}>{known ? 'Good to see you again.' : 'A chess coach you can talk to.'}</h1>
            <p className="about">{!known ? 'I go through your games with you, on the board. Give me your email address and I will send you a code to sign in.' : known.over ? 'Your 30 days are over, so I will send you a new code.' : 'You were signed out here, so I will send you a new code.'}</p>
            <Field
              ref={field}
              bare
              label="Your email address"
              type="email"
              name="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="send"
              placeholder="Your email address"
              maxLength={254}
              value={email}
              problem={problem}
              onChange={(event) => {
                setEmail(event.target.value);
                setProblem(null);
              }}
              action={<Btn type="submit" look="ink" busy={busy === 'send'}>Send me a code</Btn>}
            />
            <p className="help">
              {known?.over ? 'Your games and our talks are as you left them.' : 'New here or coming back, it is the same. No password, and you stay signed in for 30 days.'} <a href="/privacy.html">What I keep about you</a>
            </p>
            <p className="help">ChessBrain is not connected with Chess.com or Lichess, and neither of them has approved it.</p>
            {inside ? <OpenedIn app={inside} /> : null}
          </>
        ) : view === 'code' ? (
          <>
            <h1 ref={top} className="lead" tabIndex={-1}>Look in your email.</h1>
            <p className="about">I sent a code to {to}. It can take a minute.</p>
            <Field
              ref={field}
              bare
              label="The code from the email"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="go"
              placeholder="Code from the email"
              value={code}
              problem={problem}
              hint={hint}
              onChange={(event) => type(event.target.value)}
              action={<Btn type="submit" look="ink" busy={busy === 'in'}>Come in</Btn>}
            />
            <div className="acts between">
              <Btn icon="chevron-left" onClick={another}>Another address</Btn>
              <Btn className="again" disabled={pending!.againAt > now} onClick={() => turn(true)}>{againText(now, pending!.againAt)}</Btn>
            </div>
            <p className="help">You can close this page in the meantime. The code works for 15 minutes.</p>
          </>
        ) : view === 'nothing' ? (
          <>
            <h1 ref={top} className="lead" tabIndex={-1}>Nothing came?</h1>
            <p className="about">I sent it to {to} at {clockText(pending!.sentAt)}. Look in spam, and search your mail for ChessBrain. Some work and school addresses hold new senders back for a few minutes.</p>
            {trouble}
            <div className="acts">
              <Btn look="ink" busy={busy === 'send'} onClick={() => void send(pending!.email)}>Send it again</Btn>
              <Btn look="quiet" onClick={another}>It is another address</Btn>
            </div>
            <Btn className="back" icon="chevron-left" onClick={() => turn(false)}>I have the code</Btn>
          </>
        ) : view === 'over' ? (
          <>
            <h1 ref={top} className="lead" tabIndex={-1}>That code has run out.</h1>
            <p className="about">A code works for 15 minutes. I can send a new one to {to}.</p>
            {trouble}
            <div className="acts">
              <Btn look="ink" busy={busy === 'send'} onClick={() => void send(pending!.email)}>Send a new code</Btn>
              <Btn onClick={another}>Another address</Btn>
            </div>
          </>
        ) : (
          <>
            <h1 ref={top} className="lead" tabIndex={-1}>That was too many tries.</h1>
            <p className="about">{pending!.blockedUntil! > now ? `To be safe, we have to wait a while. You can ask for a new code ${whenText(pending!.blockedUntil!, now)}.` : <>That code no longer works. I can send a new one to {to}.</>}</p>
            {trouble}
            <div className="acts">
              <Btn look="ink" className="again" disabled={pending!.blockedUntil! > now} busy={busy === 'send'} onClick={() => void send(pending!.email)}>{newCodeText(now, pending!.blockedUntil!)}</Btn>
              <Btn onClick={another}>Another address</Btn>
            </div>
            {pending!.blockedUntil! > now ? <p className="help">You can close this page in the meantime.</p> : null}
          </>
        )}
      </form>
    </Door>
  );
}

/** A link in a chat opens inside that app. It works there, and somebody who would rather have it elsewhere learns how. */
function OpenedIn({ app }: { readonly app: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await toClipboard(window.location.origin)) setCopied(true);
    else showToast(`The address is ${window.location.host}`);
  };
  return (
    <div className="opened-in">
      <p>You opened this inside {app}, so you will only be signed in here. To use your own browser instead, copy the address and open it there.</p>
      <Btn icon={copied ? 'check' : 'copy'} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy the address'}</Btn>
    </div>
  );
}
