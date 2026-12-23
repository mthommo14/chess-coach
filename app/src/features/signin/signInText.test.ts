import { cleanCode, sendAgainText } from './signInText';

describe('the sign-in screen', () => {
  it('takes a code with spaces in it', () => {
    expect(cleanCode(' 1234 5678\n')).toBe('12345678');
  });

  it('offers another email only when the wait is over', () => {
    expect([sendAgainText(60), sendAgainText(1), sendAgainText(0)]).toEqual(['Send again in 60 s', 'Send again in 1 s', 'Send again']);
  });
});
