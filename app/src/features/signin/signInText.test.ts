import { againText, cleanCode, isAddress, leavingWords, newCodeText, notInText, notSentText, type Refusal } from './signInText';

const NOW = new Date(2026, 11, 27, 14, 5).getTime();
const refusal = (change: Partial<Refusal>): Refusal => ({ code: 'too_many', message: 'This address has had many codes today.', status: 429, retryAt: null, ...change });

describe('the sign-in screen', () => {
  it('takes a code however it was pasted, and nothing but its digits', () => {
    expect(['12345678', ' 1234 5678\n', '1234-5678', 'Your ChessBrain code is 12345678', 'Your code from 27 December: 1234 5678.', '1 2 3 4 5 6 7 8', '1234567890', 'one', ''].map(cleanCode)).toEqual(['12345678', '12345678', '12345678', '12345678', '12345678', '12345678', '12345678', '', '']);
    // While it is typed.
    expect(['1', '1234', '12345'].map(cleanCode)).toEqual(['1', '1234', '12345']);
  });

  it('finds an address that something is missing of', () => {
    expect(['alex@example.com', 'alex.b+chess@mail.example.co.uk', 'alex@münchen.example'].map(isAddress)).toEqual([true, true, true]);
    expect(['alex', 'alex@example', '@example.com', 'alex@example.', 'al ex@example.com', 'alex@@example.com'].map(isAddress)).toEqual([false, false, false, false, false, false]);
  });

  it('asks whether nothing came only once it could have', () => {
    expect([60_000, 500, 0, -5].map((left) => againText(NOW, NOW + left))).toEqual(['Send it again in 60 s', 'Send it again in 1 s', 'Nothing came?', 'Nothing came?']);
  });

  it('says how long it is until a new code', () => {
    expect([14.2 * 60_000, 60_000, 52_000, 0].map((left) => newCodeText(NOW, NOW + left))).toEqual(['Send a new code in 15 min', 'Send a new code in 1 min', 'Send a new code in 52 s', 'Send a new code']);
  });

  it('says why no code was sent, and when to try again by the clock of the reader', () => {
    const says = (change: Partial<Refusal>, online = true) => notSentText(refusal(change), online, NOW);
    expect(says({}, false)).toContain('You are offline.');
    expect(says({ code: 'bad_request' })).toContain('Is something missing?');
    expect(says({ code: 'unavailable', status: 503 })).toBe('The email could not be sent just now. Try again in a minute.');
    expect(says({ code: 'unavailable', status: null, message: 'ChessBrain does not answer.' })).toBe('ChessBrain does not answer.');
    expect(says({ retryAt: NOW + 40_000 })).toBe('This address has had many codes today. Try again in a minute.');
    expect(says({ retryAt: NOW + 15 * 60_000 })).toBe('This address has had many codes today. You can try again at 14:20.');
    // What the server says of the time is only true at that moment.
    expect(says({ message: 'This address has had many codes today. Try again in 15 minutes.', retryAt: NOW + 15 * 60_000 })).toBe('This address has had many codes today. You can try again at 14:20.');
    expect(says({ message: 'This address has had many codes today. Try again in 15 minutes.', retryAt: null })).toBe('This address has had many codes today. Try again in 15 minutes.');
    expect(says({ retryAt: new Date(2026, 11, 28, 8).getTime() })).toBe('This address has had many codes today. You can try again tomorrow at 08:00.');
    expect(says({ code: 'closed', status: 403, message: 'ChessBrain is not open yet.' })).toBe('ChessBrain is not open yet.');
  });

  it('says why a code did not open the door', () => {
    expect(notInText(refusal({ code: 'bad_request' }), true, NOW)).toContain('take the newest email if there are two');
    expect(notInText(refusal({ code: 'bad_request' }), false, NOW)).toContain('You are offline.');
    expect(notInText(refusal({ code: 'closed', message: 'There is no room.' }), true, NOW)).toBe('There is no room.');
  });
});

test('signing out says what would be gone, by its name when it is one thread', () => {
  expect(leavingWords({ threads: ['Evening'], results: 0 })).toBe('Signing out loses part of "Evening". It could not be saved.');
  expect(leavingWords({ threads: ['Evening', 'Morning'], results: 0 })).toBe('Signing out loses part of 2 threads. It could not be saved.');
  expect(leavingWords({ threads: [], results: 1 })).toBe('Signing out loses 1 result of a puzzle or a lesson. It could not be saved.');
  expect(leavingWords({ threads: [], results: 3 })).toBe('Signing out loses 3 results of puzzles and lessons. They could not be saved.');
  expect(leavingWords({ threads: ['Evening'], results: 1 })).toBe('Signing out loses part of "Evening" and 1 result of a puzzle or a lesson. They could not be saved.');
});
