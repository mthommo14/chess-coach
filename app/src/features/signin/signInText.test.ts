import { cleanCode, linkProblem, withoutLinkProblem } from './signInText';

describe('signing in', () => {
  it('takes a code pasted with spaces', () => {
    expect(cleanCode(' 123 456\n')).toBe('123456');
  });

  it('says why a link did not work, and nothing when there was none', () => {
    expect(linkProblem('?sign_in=link')).toMatch('new email');
    expect(linkProblem('?view=games&sign_in=browser')).toMatch('the browser that asked for it');
    expect(linkProblem('?sign_in=other')).toBeNull();
    expect(linkProblem('')).toBeNull();
  });

  it('goes on to where the player was going', () => {
    expect(withoutLinkProblem({ pathname: '/', search: '?view=review&sign_in=link&game=1' })).toBe('/?view=review&game=1');
    expect(withoutLinkProblem({ pathname: '/', search: '?sign_in=link' })).toBe('/');
  });
});
