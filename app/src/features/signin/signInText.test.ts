import { cleanCode, sendAgainText, inviteSecret } from './signInText';

describe('the sign-in screen', () => {
  it('takes a code with spaces in it', () => {
    expect(cleanCode(' 1234 5678\n')).toBe('12345678');
  });

  it('offers another email only when the wait is over', () => {
    expect([sendAgainText(60), sendAgainText(1), sendAgainText(0)]).toEqual(['Send it again in 60 s', 'Send it again in 1 s', 'Send it again']);
  });
});

test('an invite link carries its secret after the #', () => {
  expect(inviteSecret('/join', '#abc_-1')).toBe('abc_-1');
  expect(inviteSecret('/join/', '')).toBe('');
  expect(inviteSecret('/', '#abc')).toBeNull();
});
