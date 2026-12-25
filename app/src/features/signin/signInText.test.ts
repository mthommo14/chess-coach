import { cleanCode, inviteSecret, leavingWords, onItsWayText, sendAgainText } from './signInText';

describe('the sign-in screen', () => {
  it('takes a code with spaces in it', () => {
    expect(cleanCode(' 1234 5678\n')).toBe('12345678');
  });

  it('offers another email only when the wait is over', () => {
    expect([sendAgainText(60), sendAgainText(1), sendAgainText(0)]).toEqual(['Send it again in 60 s', 'Send it again in 1 s', 'Send it again']);
  });
});

test('while the email is on its way the page says what to do when none comes, for every address alike', () => {
  const says = onItsWayText('alex@example.com');
  expect(says).toContain('It can take a minute');
  expect(says).toContain('If none has come after a few minutes, send it again.');
  expect(says).toContain('alex@example.com');
  expect(onItsWayText('someone@example.com')).toBe(says.replace('alex@example.com', 'someone@example.com'));
});

test('signing out says what would be gone, by its name when it is one thread', () => {
  expect(leavingWords({ threads: ['Evening'], results: 0 })).toBe('Signing out loses part of "Evening". It could not be saved.');
  expect(leavingWords({ threads: ['Evening', 'Morning'], results: 0 })).toBe('Signing out loses part of 2 threads. It could not be saved.');
  expect(leavingWords({ threads: [], results: 1 })).toBe('Signing out loses 1 result of a puzzle or a lesson. It could not be saved.');
  expect(leavingWords({ threads: [], results: 3 })).toBe('Signing out loses 3 results of puzzles and lessons. They could not be saved.');
  expect(leavingWords({ threads: ['Evening'], results: 1 })).toBe('Signing out loses part of "Evening" and 1 result of a puzzle or a lesson. They could not be saved.');
});

test('an invite link carries its secret after the #', () => {
  expect(inviteSecret('/join', '#abc_-1')).toBe('abc_-1');
  expect(inviteSecret('/join/', '')).toBe('');
  expect(inviteSecret('/', '#abc')).toBeNull();
});
