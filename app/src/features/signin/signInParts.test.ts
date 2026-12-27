/** What the sign-in keeps in the browser, and what it knows from where it is opened. */
import '../../../dev/fake-page';

import { noteServerTime } from '@/api/clock';

import { clockText, dateText, sinceText, whenText } from './clockWords';
import { ownerOf } from './forget';
import { appIn } from './inApp';
import { keepPending, KEY, readPending, type Pending } from './pending';
import { endSession, isNewHere, keepSession, knownHere, lastEmail, sessionHolds } from './session';

const MINUTE = 60_000;
beforeEach(() => window.localStorage.clear());

describe('a code that somebody waits for', () => {
  const now = Date.now();
  const pending: Pending = { email: 'alex@example.com', ask: 'a1', sentAt: now, againAt: now + MINUTE, expiresAt: now + 15 * MINUTE, blockedUntil: null, left: false };

  test('is there again when a phone has loaded the page again', () => {
    keepPending(pending);
    expect(readPending(now + 5 * MINUTE)).toEqual(pending);
    // Also just after it has run out, so that the page can say so.
    expect(readPending(now + 20 * MINUTE)).toEqual(pending);
    keepPending(null);
    expect(readPending(now)).toBeNull();
  });

  test('gives its place to the address when it ran out long ago', () => {
    keepPending(pending);
    expect(readPending(now + 90 * MINUTE)).toEqual({ ...pending, left: true });
    keepPending({ ...pending, blockedUntil: now + 80 * MINUTE });
    expect(readPending(now + 90 * MINUTE)!.left).toBe(false);
  });

  test('is none when what was kept is not whole', () => {
    for (const kept of ['', 'null', '7', '{', JSON.stringify({ ...pending, ask: 7 }), JSON.stringify({ ...pending, expiresAt: '15' })]) {
      window.localStorage.setItem(KEY, kept);
      expect(readPending(now)).toBeNull();
    }
  });
});

describe('the session as the browser knows it', () => {
  const soon = () => new Date(Date.now() + 60 * MINUTE).toISOString();

  test('opens the app early only for who has a player', () => {
    keepSession(soon(), 'alex@example.com', false);
    expect([sessionHolds(), isNewHere()]).toEqual([false, true]);
    keepSession(soon(), 'alex@example.com', true);
    expect([sessionHolds(), isNewHere()]).toEqual([true, false]);
  });

  test('leaves the address when it is over, and says which way it ended', () => {
    expect(knownHere()).toBeNull();
    keepSession(soon(), 'alex@example.com', true);
    endSession();
    expect([sessionHolds(), lastEmail(), knownHere()]).toEqual([false, 'alex@example.com', { email: 'alex@example.com', over: false }]);
    expect(knownHere(Date.now() + 61 * MINUTE)).toEqual({ email: 'alex@example.com', over: true });
  });

  test('is kept by the clock of this device, however wrong that is', () => {
    noteServerTime(new Date(Date.now() - 3 * 60 * MINUTE).toUTCString());
    keepSession(new Date(Date.now() - 2 * 60 * MINUTE).toISOString(), 'alex@example.com', true);
    expect(sessionHolds()).toBe(true);
    noteServerTime(new Date().toUTCString());
  });

  test('is no more after a sign-out, and nobody is known on the owner’s own computer', () => {
    keepSession(soon(), 'alex@example.com', true);
    keepSession(null, null, true);
    expect([sessionHolds(), knownHere()]).toEqual([false, null]);
  });
});

test('what is kept says whose it is', () => {
  expect(['chess-coach.threads.v2', 'chess-coach.thread.v2:t_1', 'chess-coach.set.set_1.v1'].map(ownerOf)).toEqual([null, null, null]);
  expect(['chess-coach.threads.v2@p2', 'chess-coach.thread.v2@p2:t_1', 'chess-coach.answer:player@p2', 'chess-coach.threads.v2@new'].map(ownerOf)).toEqual(['p2', 'p2', 'p2', 'new']);
  expect(['chess-coach.desktop-appearance.v1', 'chess-coach.table.v1', 'chess-coach.who.v1', 'chess-coach.code.v1', 'chess-coach.next-game.v1', 'theirs'].map(ownerOf)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
});

test('the browser inside a chat app is known by its name', () => {
  const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  expect(appIn(`${phone} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/489.0;FBBV/1;FBDV/iPhone15,2]`)).toBe('Messenger');
  expect(appIn('Mozilla/5.0 (Linux; Android 15; wv) Chrome/131.0 Mobile Safari/537.36 [FB_IAB/MESSENGER;FBAV/489.0;]')).toBe('Messenger');
  expect(appIn(`${phone} Mobile/15E148 [FBAN/FBIOS;FBAV/489.0]`)).toBe('Facebook');
  expect(appIn(`${phone} Mobile/15E148 Instagram 360.0.0`)).toBe('Instagram');
  expect(appIn(`${phone} Version/18.2 Mobile/15E148 Safari/604.1`)).toBeNull();
});

describe('times in words', () => {
  const at = (iso: string) => Date.parse(iso);
  const now = at('2026-12-27T06:05:00Z');
  const PERTH = 'Australia/Perth';

  test('are those of the zone that is meant', () => {
    expect([clockText(now, PERTH), clockText(now, 'UTC'), dateText(at('2027-01-26T20:00:00Z'), PERTH)]).toEqual(['14:05', '06:05', '27 January 2027']);
  });
  test('say when something can be done again', () => {
    expect([at('2026-12-27T06:20:00Z'), at('2026-12-28T00:00:00Z'), at('2027-01-14T00:00:00Z')].map((one) => whenText(one, now, PERTH))).toEqual(['at 14:20', 'tomorrow at 08:00', 'on 14 January']);
  });
  test('and when it was done', () => {
    expect([at('2026-12-27T06:00:00Z'), at('2026-12-26T01:05:00Z'), at('2026-12-12T00:00:00Z'), at('2025-12-12T00:00:00Z')].map((one) => sinceText(one, now, PERTH))).toEqual(['today at 14:00', 'yesterday at 09:05', 'on 12 December', 'on 12 December 2025']);
  });
});
