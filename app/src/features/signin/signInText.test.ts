import { cleanCode, onItsWayText, sendAgainText, inviteSecret } from './signInText';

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

test('an invite link carries its secret after the #', () => {
  expect(inviteSecret('/join', '#abc_-1')).toBe('abc_-1');
  expect(inviteSecret('/join/', '')).toBe('');
  expect(inviteSecret('/', '#abc')).toBeNull();
});
